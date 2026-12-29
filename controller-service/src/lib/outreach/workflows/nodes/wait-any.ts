import { nodePorts } from '../node-manifest'
import type { WorkflowEventKind } from '../types'
import { at, minutesOf } from './shared'
import type { NodeExecutor } from './types'
import { failureBeforePark, heardFailure, MESSAGE_FAILED } from './undelivered'

/** The events a node is configured to listen for: the manifest's own port list minus the timeout. */
const listened = (config: Record<string, unknown>): WorkflowEventKind[] => nodePorts({ type: 'wait.any', config }).filter(p => p !== 'timeout') as WorkflowEventKind[]

/**
 * Parks the run on several events at once. The engine resumes it for any of them (the wait lists them in `events`);
 * the exit is the event's own name. A custom event only counts when its name is the one asked for.
 */
export const waitAny: NodeExecutor = {
  async execute(ctx) {
    const events = listened(ctx.config)
    if (!events.length) return { kind: 'fail', error: 'no_events' }
    const name = String(ctx.config.name ?? '').trim()
    if (events.includes('custom') && !name) return { kind: 'fail', error: 'no_event_name' }
    const wait = { event: events[0], events, match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() }
    if (!events.includes(MESSAGE_FAILED)) return { kind: 'wait', wait, output: { events } }
    // A message of ours that failed before the run got here takes its exit at once.
    const { early, keep } = await failureBeforePark(ctx)
    return early ? { kind: 'next', port: MESSAGE_FAILED, output: { ...early, event: MESSAGE_FAILED } } : { kind: 'wait', wait, output: { events, ...keep } }
  },
  resume(ctx, event) {
    if (event === 'timeout') return { port: 'timeout', output: { timedOut: true } }
    const events = listened(ctx.config)
    if (!events.includes(event.kind)) return { keepWaiting: true }
    if (event.kind === 'custom' && String(event.data.name ?? '') !== String(ctx.config.name ?? '').trim()) return { keepWaiting: true }
    if (event.kind === MESSAGE_FAILED) {
      const failed = heardFailure(ctx, event.data ?? {})
      return failed ? { port: event.kind, output: { ...failed, event: event.kind } } : { keepWaiting: true }
    }
    return { port: event.kind, output: { ...event.data, event: event.kind } }
  },
}
