import { CALENDAR_EXECUTORS } from './calendar'
import { GMAIL_EXECUTORS } from './gmail'
import type { NodeExecutor } from './types'

// The Gmail and Calendar nodes. A polling trigger only hands its run's trigger data on (google-poll.ts starts the runs).
const start: NodeExecutor = {
  async execute(ctx) {
    return { kind: 'next', port: 'out', output: { ...(ctx.run.context.trigger.data ?? {}) } }
  },
}

export const GOOGLE_EXECUTORS: Record<string, NodeExecutor> = {
  ...GMAIL_EXECUTORS,
  ...CALENDAR_EXECUTORS,
  'trigger.gmail': start,
  'trigger.calendar': start,
}
