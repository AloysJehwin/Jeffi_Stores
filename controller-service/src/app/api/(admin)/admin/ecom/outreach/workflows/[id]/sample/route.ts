import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { outreachPool } from '@controller/lib/outreach/db'
import { getRun, listRuns } from '@controller/lib/outreach/workflows/runs'
import { listRunLogs } from '@controller/lib/outreach/workflows/run-log'
import { getWorkflowRow } from '@controller/lib/outreach/workflows/store'
import { redact } from '@controller/lib/outreach/workflows/redact'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const MAX_BYTES = 1_000_000

const bytesOf = (v: unknown): number => {
  try {
    return JSON.stringify(v)?.length ?? 0
  } catch {
    return 0
  }
}

/** Keeps values until the total passes the budget; each later one that does not fit becomes { truncated, bytes }. */
function budgeted() {
  let used = 0
  return (v: unknown): unknown => {
    const n = bytesOf(v)
    if (used + n > MAX_BYTES) return { truncated: true, bytes: n }
    used += n
    return v
  }
}

// GET ?list=1 → { runs: last 20 of this workflow }; GET ?runId= (default: the latest test run, else the latest run)
// → { run, context, contact, steps } trimmed to the nodes of the workflow's graph, outputs capped at about 1 MB in all.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const q = req.nextUrl.searchParams
  try {
    if (q.get('list')) {
      const rows = await listRuns(id, { limit: 20 })
      return NextResponse.json({ runs: rows.map(r => ({ id: r.id, status: r.status, source: r.source, startedAt: r.started_at, test: r.is_test })) })
    }
    let runId = q.get('runId')
    if (runId && !UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
    if (!runId) {
      const r = await outreachPool().query(`SELECT id FROM workflow_runs WHERE workflow_id = $1 ORDER BY is_test DESC, started_at DESC LIMIT 1`, [id])
      runId = r.rows?.[0]?.id ?? null
      if (!runId) return NextResponse.json({ run: null, context: null, contact: null, steps: [] })
    }
    const detail = await getRun(runId)
    if (!detail || detail.run.workflow_id !== id) return NextResponse.json({ error: await controllerApi('runNotFound') }, { status: 404 })
    const wf = await getWorkflowRow(id)
    const graph = wf?.draft_graph ?? detail.workflow?.graph
    const ids = new Set((graph?.nodes ?? []).map(n => n.id))
    const keep = (nodeId: string) => !graph || ids.has(nodeId)
    const cap = budgeted()
    const { run } = detail
    const nodes: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(run.context.nodes ?? {})) if (keep(k)) nodes[k] = cap(v)
    let logs: Awaited<ReturnType<typeof listRunLogs>> = []
    try {
      logs = await listRunLogs(runId, { limit: 400 })
    } catch {
      /* the log is a bonus for the error view */
    }
    const http = (nodeId: string, seq: number | null) => logs.filter(l => l.kind === 'http' && l.node_id === nodeId && (seq == null || l.seq == null || l.seq === seq)).slice(-3).map(l => redact({ message: l.message, level: l.level, data: l.data }))
    const steps = detail.steps
      .filter(s => keep(s.node_id))
      .map(s => ({
        id: s.id,
        node_id: s.node_id,
        node_type: s.node_type,
        status: s.status,
        port: s.port,
        attempt: s.attempt,
        seq: s.seq,
        started_at: s.started_at,
        finished_at: s.finished_at,
        error: s.error,
        output: cap(s.output),
        http: s.status === 'error' || s.error ? http(s.node_id, s.seq) : [],
      }))
    return NextResponse.json({
      run: { id: run.id, status: run.status, source: run.source, startedAt: run.started_at, test: run.is_test, error: run.error },
      context: { trigger: run.context.trigger, vars: run.context.vars ?? {}, nodes },
      contact: detail.contact ?? null,
      steps,
    })
  } catch (e) {
    return failure(e)
  }
}
