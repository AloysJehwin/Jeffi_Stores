import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { queryMany } from '@/lib/shared/db'
import { afterResponse } from '@/lib/shared/after-response'
import { controlsOwner } from '../access'
import { ControlsBusyError, JobStartError, rollbackCheck, runTick, startRollback } from '../jobs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const AFTER_BUDGET_MS = 4 * 60_000

// History: every run and rollback with its progress. A snapshot can hold thousands of rows, so the list carries
// their counts per kind and the first 20 of the main kind, not the snapshot.
const LIST_SQL = `
  SELECT l.id, l.operation, l.target, l.status, l.value, l.total, l.processed, l.failed_count, l.failures, l.error, l.changed_count, l.changed_since,
         l.product_count, l.applied_by, l.applied_at, l.finished_at, l.rolled_back_at, l.rolled_back_by, l.is_rollback, l.rollback_of,
         CASE jsonb_typeof(l.snapshot)
           WHEN 'array' THEN jsonb_build_object('products', jsonb_array_length(l.snapshot))
           WHEN 'object' THEN (SELECT COALESCE(jsonb_object_agg(k, jsonb_array_length(l.snapshot->k)), '{}'::jsonb)
                                 FROM jsonb_object_keys(l.snapshot) AS k WHERE jsonb_typeof(l.snapshot->k) = 'array')
           ELSE '{}'::jsonb END AS counts,
         CASE jsonb_typeof(l.snapshot)
           WHEN 'array' THEN (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM (SELECT e FROM jsonb_array_elements(l.snapshot) AS e LIMIT 20) s)
           WHEN 'object' THEN (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb)
                                 FROM (SELECT e FROM jsonb_array_elements(COALESCE(l.snapshot->(CASE WHEN l.operation = 'set_images' THEN 'productImages' ELSE l.target::text END), '[]'::jsonb)) AS e
                                       LIMIT 20) s)
           ELSE '[]'::jsonb END AS sample
    FROM controls_operation_log l`

export async function GET(request: NextRequest) {
  const gate = await controlsOwner(request, 'controls:read')
  if (gate.denied) return gate.denied
  // Optional limit/offset pages the log (the page loads 10 at a time); no params = latest 50.
  const sp = request.nextUrl.searchParams
  // ?check=<entry>: what its rollback would leave as it is, for the confirm box.
  if (sp.has('check')) {
    const t = await getTranslations('admin.core')
    const id = sp.get('check') ?? ''
    const check = UUID.test(id) ? await rollbackCheck(id) : null
    return check ? NextResponse.json(check) : NextResponse.json({ error: t('api.controls.logNotFound') }, { status: 404 })
  }
  const paged = sp.has('limit')
  const limit = paged ? Math.min(50, Math.max(1, Number(sp.get('limit')) || 10)) : 50
  const offset = paged ? Math.max(0, Number(sp.get('offset')) || 0) : 0
  const rows = await queryMany(`${LIST_SQL} ORDER BY l.applied_at DESC, l.id LIMIT $1 OFFSET $2`, [paged ? limit + 1 : limit, offset])
  if (!paged) return NextResponse.json({ logs: rows })
  return NextResponse.json({ logs: rows.slice(0, limit), hasMore: rows.length > limit })
}

// Starts the rollback of a finished entry as a job of its own.
export async function POST(request: NextRequest) {
  const gate = await controlsOwner(request, 'controls:write')
  if (gate.denied) return gate.denied
  const t = await getTranslations('admin.core')
  const { log_id } = await request.json().catch(() => ({}))
  if (typeof log_id !== 'string' || !UUID.test(log_id)) return NextResponse.json({ error: t('api.controls.logIdRequired') }, { status: 400 })
  try {
    const job = await startRollback(log_id, { email: gate.admin.email ?? null, adminId: gate.admin.adminId ?? null })
    await afterResponse(() => runTick(AFTER_BUDGET_MS))
    return NextResponse.json({ success: true, log_id: job.id, rollback_of: log_id, status: 'queued', total: job.total })
  } catch (e: any) {
    if (e instanceof JobStartError) return NextResponse.json({ error: e.message }, { status: e.status })
    if (e instanceof ControlsBusyError) return NextResponse.json({ error: t('api.controls.jobs.busy'), code: 'busy' }, { status: 409 })
    return NextResponse.json({ error: e?.message || t('api.controls.rollbackFailed') }, { status: 500 })
  }
}
