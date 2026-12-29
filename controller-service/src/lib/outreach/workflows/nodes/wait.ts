import { mediaFieldsOf } from '../../reply-media'
import { WORKFLOW_EVENT_KINDS, type WorkflowEventKind } from '../types'
import { at, minutesOf } from './shared'
import type { NodeContext, NodeExecutor, ResumeResult } from './types'
import { failureBeforePark, heardFailure, MESSAGE_FAILED } from './undelivered'

const timeout = (): ResumeResult => ({ port: 'timeout', output: { timedOut: true } })

/** Parks the run on one event for this subject, with a timeout. */
const park = (ctx: NodeContext, event: WorkflowEventKind, match: Record<string, unknown> = {}) =>
  ({ kind: 'wait' as const, wait: { event, match, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() } })

export const waitReply: NodeExecutor = {
  async execute(ctx) {
    return park(ctx, 'whatsapp.reply')
  },
  resume(_ctx, event) {
    if (event === 'timeout') return timeout()
    const d = event.data
    return { port: 'reply', output: { text: typeof d.text === 'string' ? d.text : '', messageId: d.messageId ?? null, hasMedia: !!d.hasMedia, ...mediaFieldsOf(d) } }
  },
}

export const waitEvent: NodeExecutor = {
  async execute(ctx) {
    // A wait on an event nothing emits would only ever end by its timeout: refuse it.
    if (!(WORKFLOW_EVENT_KINDS as readonly string[]).includes(String(ctx.config.event))) return { kind: 'fail', error: 'invalid_event' }
    // A custom event is told apart by its name (Emit event raises it).
    if (ctx.config.event === 'custom') {
      const name = String(ctx.config.name ?? '').trim()
      return name ? park(ctx, 'custom', { name }) : { kind: 'fail', error: 'no_event_name' }
    }
    if (ctx.config.event === MESSAGE_FAILED) {
      // A message of ours that failed before the run got here ends the wait at once.
      const { early, keep } = await failureBeforePark(ctx)
      if (early) return { kind: 'next', port: 'event', output: early }
      return { ...park(ctx, MESSAGE_FAILED), ...(keep.failedSeen ? { output: keep } : {}) }
    }
    return park(ctx, ctx.config.event as WorkflowEventKind)
  },
  resume(ctx, event) {
    if (event === 'timeout') return timeout()
    if (event.kind === MESSAGE_FAILED) {
      // Only a message of this run (or of no run, like the call agent's) counts, and only once.
      const failed = heardFailure(ctx, event.data ?? {})
      return failed ? { port: 'event', output: failed } : { keepWaiting: true }
    }
    return { port: 'event', output: { ...event.data } }
  },
}

/** `until`, moved into the contact's calling window when "calling hours only" is on. Test numbers are called at any hour. */
export async function inCallingHours(ctx: NodeContext, until: Date): Promise<Date> {
  if (ctx.testRecipient || !(ctx.config.callingHoursOnly === true || ctx.config.callingHoursOnly === 'true')) return until
  try {
    const { getProgramState } = await import('../../program-state')
    const { inCallingWindow, nextWindowTime } = await import('../../worker')
    const { settingsProgram } = await import('../../agent/runtime')
    const { isTestNumber } = await import('../../reach')
    const state = await getProgramState(settingsProgram(ctx.contact)).catch(() => null)
    if (!inCallingWindow(until, state) && !isTestNumber(state, ctx.contact.phone)) return nextWindowTime(until, state)
  } catch {
    // The window could not be read: the plain delay still holds the run; the dialler enforces its own window.
  }
  return until
}

/** A fixed wait. The engine holds the run until `until` and then continues from the node's exit. */
export const delay: NodeExecutor = {
  async execute(ctx) {
    const until = await inCallingHours(ctx, at(ctx.now, minutesOf(ctx.config.minutes, 60)))
    return { kind: 'delay', until: until.toISOString() }
  },
}
