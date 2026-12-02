import type { NodeExecutor } from './types'

// A trigger only hands its run's trigger data to the next node.
const start: NodeExecutor = {
  async execute(ctx) {
    return { kind: 'next', port: 'out', output: { ...(ctx.run.context.trigger.data ?? {}) } }
  },
}

export const TRIGGER_NODES: Record<string, NodeExecutor> = {
  'trigger.manual': start,
  'trigger.list': start,
  'trigger.event': start,
  'trigger.webhook': start,
}
