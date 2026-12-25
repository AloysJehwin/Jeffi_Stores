import { dryOut, failWith, inToolMode, isDry, out, runTool, safely, subCtx, text } from './apps-shared'
import { notifyStaff } from './channels'
import { humanTask } from './human-task'
import { humanApproval } from './people'
import { ASKED_TO_STOP, stopNote } from './shared'
import { isKeepWaiting, isReWait, type KeepWaiting, type NodeContext, type NodeExecutor, type ReWait, type ResumeResult } from './types'
import type { NodeResult } from '../types'

// Team (service node): the people who run the business. A notification in their bell, a task for them, or a question the run waits
// on. Waiting ends in one exit whose item says what they decided (status), so an If or Switch after it routes the answer.

const PRIORITIES = ['low', 'medium', 'high', 'urgent']

const flag = (v: unknown): boolean => v === true || v === 'true'

async function createTask(ctx: NodeContext): Promise<NodeResult> {
  const c = ctx.config
  const title = text(c.title, 200)
  if (!title) return failWith('no_title')
  const details = text(c.details, 2000)
  // An agent's tool never parks the run: it adds the task and carries on.
  const waits = flag(c.waitUntilDone) && !inToolMode(ctx)
  if (waits) {
    if (isDry(ctx)) return dryOut('create_task', { title, details, assignee: c.assignee, waitUntilDone: true })
    return humanTask.execute(subCtx(ctx, { title, details, assignee: c.assignee, timeoutMinutes: c.timeoutMinutes }))
  }
  const priority = text(c.priority, 10).toLowerCase()
  const args = { title, ...(details ? { details: details.slice(0, 1000) } : {}), ...(PRIORITIES.includes(priority) ? { priority } : {}) }
  if (isDry(ctx)) return dryOut('create_task', args)
  const r = await runTool(ctx, 'createStaffTask', args)
  if (r.ok) return out({ ok: true, ...(r.data ?? {}) })
  // No task on a customer who opted out, but the team still hears of it (a complaint, say) and that nobody is to ring them.
  if (['opted_out', 'suppressed'].includes(r.error ?? '') && !inToolMode(ctx)) return bell(ctx, { title, message: `${stopNote(ctx) ? '' : ASKED_TO_STOP}${details}`, severity: 'warning' }, { created: false })
  return failWith(r.error ?? 'failed')
}

/** The bell, and the run goes on. */
async function bell(ctx: NodeContext, config: { title: string; message: unknown; severity: unknown }, extra: Record<string, unknown> = {}): Promise<NodeResult> {
  const r = await notifyStaff.execute(subCtx(ctx, config))
  return r.kind === 'next' ? out({ ok: true, ...extra, ...(r.output ?? {}) }) : r
}

async function askApproval(ctx: NodeContext): Promise<NodeResult> {
  const c = ctx.config
  const title = text(c.title, 200)
  if (!title) return failWith('no_title')
  if (inToolMode(ctx)) return failWith('not_a_tool: this node waits')
  if (isDry(ctx)) return dryOut('send_for_approval', { title, details: text(c.details, 2000), approvals: c.approvals })
  return humanApproval.execute(subCtx(ctx, { title, details: c.details, approvals: c.approvals, timeoutMinutes: c.timeoutMinutes }))
}

export const team: NodeExecutor = {
  execute: safely(async ctx => {
    switch (String(ctx.config.operation ?? 'notify_staff')) {
      case 'notify_staff': {
        const title = text(ctx.config.title, 200)
        if (!title) return failWith('no_title')
        if (isDry(ctx)) return dryOut('notify_staff', { title, message: text(ctx.config.message, 1000), severity: ctx.config.severity })
        return bell(ctx, { title, message: ctx.config.message, severity: ctx.config.severity })
      }
      case 'create_task':
        return createTask(ctx)
      case 'send_for_approval':
        return askApproval(ctx)
      default:
        return failWith('unknown_operation')
    }
  }),

  async resume(ctx, event): Promise<ResumeResult | KeepWaiting | ReWait> {
    const approval = ctx.config.operation === 'send_for_approval'
    const r = await (approval ? humanApproval : humanTask).resume!(ctx, event)
    if (isKeepWaiting(r) || isReWait(r)) return r
    // Every way the wait ends leaves by the one exit; the item says which (the engine records `heard` and the node's output as usual).
    const decision = r.port
    return { ...r, port: 'out', output: { ...(r.output ?? {}), ok: true, decision, ...(approval ? { approved: decision === 'approved' } : {}) } }
  },
}
