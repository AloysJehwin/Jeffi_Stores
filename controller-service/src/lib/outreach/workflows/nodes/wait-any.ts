import { nodePorts } from '../node-manifest'
import type { WorkflowEventKind } from '../types'
import { at, minutesOf } from './shared'
import type { NodeExecutor } from './types'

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
    return { kind: 'wait', wait: { event: events[0], events, match: {}, timeoutAt: at(ctx.now, minutesOf(ctx.config.timeoutMinutes, 1440)).toISOString() }, output: { events } }
  },
  resume(ctx, event) {
    if (event === 'timeout') return { port: 'timeout', output: { timedOut: true } }
    const events = listened(ctx.config)
    if (!events.includes(event.kind)) return { keepWaiting: true }
    if (event.kind === 'custom' && String(event.data.name ?? '') !== String(ctx.config.name ?? '').trim()) return { keepWaiting: true }
    return { port: event.kind, output: { ...event.data, event: event.kind } }
  },
}
