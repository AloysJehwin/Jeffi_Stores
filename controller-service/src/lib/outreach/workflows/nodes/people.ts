import { at, minutesOf, stopNote } from './shared'
import type { NodeExecutor } from './types'

export interface Approval {
  by: string
  note: string | null
  at: string
}

const prior = (ctx: Parameters<NonNullable<NodeExecutor['resume']>>[0]): Record<string, unknown> => {
  const o = ctx.run.context.nodes[ctx.node.id]
  return o && typeof o === 'object' ? (o as Record<string, unknown>) : {}
}

/**
 * Parks the run until staff decide it from the run view (POST .../runs/<id>/decision emits 'approval.decided').
 * Approvals count up with the engine's keep-waiting; any rejection ends it at once.
 */
export const humanApproval: NodeExecutor = {
  async execute(ctx) {
    const title = String(ctx.config.title ?? '').trim().slice(0, 200)
    const details = `${stopNote(ctx)}${String(ctx.config.details ?? '').trim()}`.trim().slice(0, 2000)
    const raw = Number(ctx.config.approvals)
    const needed = Number.isFinite(raw) ? Math.min(5, Math.max(1, Math.round(raw))) : 1
    await import('@/lib/shared/admin-notify').then(m => m.createAdminNotification({
      type: 'workflow_approval',
      category: 'support',
      title: `Approval needed: ${title}`,
      message: details || null,
      link: `/workflows/runs/${ctx.run.id}`,
      entityType: 'workflow_run',
      entityId: `${ctx.run.id}:${ctx.node.id}`.slice(0, 64),
      severity: 'warning',
    })).catch(() => {})
    return {
      kind: 'wait',
      wait: { event: 'approval.decided', match: { runId: ctx.run.id, nodeId: ctx.node.id }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 2880)).toISOString() },
      output: { status: 'pending', title, details, approvalsNeeded: needed, approvals: [] as Approval[] },
    }
  },
  resume(ctx, event) {
    const was = prior(ctx)
    if (event === 'timeout') return { port: 'timeout', output: { ...was, status: 'timeout', timedOut: true } }
    const d = event.data
    const note = typeof d.note === 'string' && d.note.trim() ? d.note.trim().slice(0, 500) : null
    const by = String(d.by ?? 'staff')
    if (d.decision === 'reject') return { port: 'rejected', output: { ...was, status: 'rejected', decidedBy: by, note } }
    if (d.decision !== 'approve') return { keepWaiting: true }
    const have = Array.isArray(was.approvals) ? (was.approvals as Approval[]) : []
    if (have.some(a => a.by === by)) return { keepWaiting: true }
    const approvals = [...have, { by, note, at: typeof event.at === 'string' ? event.at : new Date().toISOString() }]
    const needed = Number(was.approvalsNeeded) || 1
    if (approvals.length < needed) return { keepWaiting: true, progress: { approvals } }
    return { port: 'approved', output: { ...was, status: 'approved', approvals, decidedBy: by, note } }
  },
}
