import { at, minutesOf, stopNote } from './shared'
import type { NodeExecutor } from './types'

const prior = (ctx: Parameters<NonNullable<NodeExecutor['resume']>>[0]): Record<string, unknown> => {
  const o = ctx.run.context.nodes[ctx.node.id]
  return o && typeof o === 'object' ? (o as Record<string, unknown>) : {}
}

/**
 * A task for staff: a bell notification, then the run parks on the same 'approval.decided' event the approval node
 * uses, until someone marks it done (decision 'done' from the run view's decision route) or the time runs out. The
 * output's `task: true` is how the decision route and the run view tell a task from an approval.
 */
export const humanTask: NodeExecutor = {
  async execute(ctx) {
    const title = String(ctx.config.title ?? '').trim().slice(0, 200)
    if (!title) return { kind: 'fail', error: 'no_title' }
    const details = `${stopNote(ctx)}${String(ctx.config.details ?? '').trim()}`.trim().slice(0, 2000)
    const assignee = String(ctx.config.assignee ?? '').trim().slice(0, 100)
    await import('@/lib/shared/admin-notify').then(m => m.createAdminNotification({
      type: 'workflow_task',
      category: 'support',
      title: `Task${assignee ? ` for ${assignee}` : ''}: ${title}`,
      message: details || null,
      link: `/workflows/runs/${ctx.run.id}`,
      entityType: 'workflow_run',
      entityId: `${ctx.run.id}:${ctx.node.id}`.slice(0, 64),
      severity: 'warning',
    })).catch(() => {})
    return {
      kind: 'wait',
      wait: { event: 'approval.decided', match: { runId: ctx.run.id, nodeId: ctx.node.id }, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 2880)).toISOString() },
      output: { status: 'pending', task: true, title, details, assignee },
    }
  },
  resume(ctx, event) {
    const was = prior(ctx)
    if (event === 'timeout') return { port: 'timeout', output: { ...was, status: 'timeout', timedOut: true } }
    const d = event.data
    // Approve and reject belong to approval nodes; only "done" finishes a task.
    if (d.decision !== 'done') return { keepWaiting: true }
    const note = typeof d.note === 'string' && d.note.trim() ? d.note.trim().slice(0, 500) : null
    return { port: 'done', output: { ...was, status: 'done', doneBy: String(d.by ?? 'staff'), note, doneAt: typeof event.at === 'string' ? event.at : new Date().toISOString() } }
  },
}
