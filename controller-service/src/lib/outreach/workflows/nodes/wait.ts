import type { WorkflowEventKind } from '../types'
import { at, minutesOf } from './shared'
import type { NodeContext, NodeExecutor, ResumeResult } from './types'

const timeout = (): ResumeResult => ({ port: 'timeout', output: { timedOut: true } })

/** Parks the run on one event for this subject, with a timeout. */
const park = (ctx: NodeContext, event: WorkflowEventKind) =>
  ({ kind: 'wait' as const, wait: { event, match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() } })

export const waitReply: NodeExecutor = {
  async execute(ctx) {
    return park(ctx, 'whatsapp.reply')
  },
  resume(_ctx, event) {
    if (event === 'timeout') return timeout()
    const d = event.data
    return { port: 'reply', output: { text: typeof d.text === 'string' ? d.text : '', messageId: d.messageId ?? null, hasMedia: !!d.hasMedia } }
  },
}

export const waitEvent: NodeExecutor = {
  async execute(ctx) {
    return park(ctx, ctx.config.event as WorkflowEventKind)
  },
  resume(_ctx, event) {
    return event === 'timeout' ? timeout() : { port: 'event', output: { ...event.data } }
  },
}

/** A fixed wait. The engine holds the run until `until` and then continues from the node's exit. */
export const delay: NodeExecutor = {
  async execute(ctx) {
    let until = at(ctx.now, minutesOf(ctx.config.minutes, 60))
    if (ctx.config.callingHoursOnly === true || ctx.config.callingHoursOnly === 'true') {
      const { getProgramState } = await import('../../program-state')
      const { inCallingWindow, nextWindowTime } = await import('../../worker')
      const { settingsProgram } = await import('../../agent/runtime')
      const state = await getProgramState(settingsProgram(ctx.contact)).catch(() => null)
      if (!inCallingWindow(until, state)) until = nextWindowTime(until, state)
    }
    return { kind: 'delay', until: until.toISOString() }
  },
}
