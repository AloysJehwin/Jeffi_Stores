import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { queryOne } from '@/lib/shared/db'
import { afterResponse } from '@/lib/shared/after-response'
import { controlsOwner } from '../../access'
import { runTick } from '../../jobs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// A Controls job's progress (History polls it while the job runs). A job left waiting (no runner since a restart)
// is picked up again from here as well as by the cron.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await controlsOwner(request, 'controls:read')
  if (gate.denied) return gate.denied
  const { id } = await params
  const job = UUID.test(id)
    ? await queryOne<{ status: string; stalled: boolean }>(
        `SELECT id, operation, target, status, total, processed, failed_count, failures, error, changed_count, changed_since, is_rollback, rollback_of,
                applied_at, finished_at, rolled_back_at,
                (status = 'queued' OR (status = 'running' AND (heartbeat_at IS NULL OR heartbeat_at < NOW() - interval '2 minutes'))) AS stalled
           FROM controls_operation_log WHERE id = $1`,
        [id]
      )
    : null
  if (!job) {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.controls.jobNotFound') }, { status: 404 })
  }
  const { stalled, ...rest } = job
  if (stalled) await afterResponse(() => runTick(4 * 60_000))
  return NextResponse.json({ job: rest })
}
