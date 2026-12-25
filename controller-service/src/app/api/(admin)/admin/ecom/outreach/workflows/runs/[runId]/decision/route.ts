import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { recordEvent } from '@controller/lib/outreach/events'
import { emitWorkflowEvent } from '@controller/lib/outreach/workflows/engine'
import { getRun } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

const Body = z.object({ nodeId: z.string().min(1).max(64), decision: z.enum(['approve', 'reject', 'done']), note: z.string().trim().max(500).optional() })

// POST { nodeId, decision: 'approve' | 'reject' | 'done', note? } → decides the run's pending step: a Human approval node takes approve (counts one) or reject (ends it at once), an Assign a task node takes done. 409 when the run is not waiting on that node, or the decision does not fit it.
export async function POST(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  const { nodeId, decision, note } = parsed.data
  try {
    const found = await getRun(runId)
    if (!found) return NextResponse.json({ error: await controllerApi('runNotFound') }, { status: 404 })
    const { run } = found
    if (run.status !== 'waiting' || run.wait?.event !== 'approval.decided' || run.wait.nodeId !== nodeId) {
      return NextResponse.json({ error: 'This run is not waiting for that approval' }, { status: 409 })
    }
    // A task (human.task marks its output `task: true`) is only finished with 'done'; an approval only decides with approve or reject.
    const step = run.context?.nodes?.[nodeId] as { task?: unknown; approvals?: { by?: string }[] } | undefined
    const isTask = step?.task === true
    if ((decision === 'done') !== isTask) return NextResponse.json({ error: isTask ? 'A task is marked done, not approved or rejected' : 'Only a task can be marked done' }, { status: 409 })
    // Each person counts once.
    if (decision === 'approve' && step?.approvals?.some(a => a.by === admin.label)) return NextResponse.json({ ok: true, decision })
    // The key names who and what: `since` stays the same while the step waits for the next approval.
    const r = await emitWorkflowEvent({ kind: 'approval.decided', subjectType: run.subject_type, subjectId: run.subject_id, data: { runId, nodeId, decision, note: note ?? null, by: admin.label }, dedupeKey: `approval:${runId}:${nodeId}:${run.wait.since ?? ''}:${admin.label}:${decision}` })
    if (!r.resumed) return NextResponse.json({ error: 'The decision could not be recorded; try again' }, { status: 409 })
    await recordEvent(run.subject_id, 'workflow_approval', { actor: admin.label, data: { runId, nodeId, decision } }).catch(() => {})
    return NextResponse.json({ ok: true, decision })
  } catch (e) {
    return failure(e)
  }
}
