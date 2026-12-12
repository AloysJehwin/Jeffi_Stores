import { NODE_MANIFEST } from '../node-manifest'
import type { NodeExecutor } from './types'

// The n8n core nodes run in the items engine only (items/nodes): in an older workflow they fail with items_only.
const itemsOnly: NodeExecutor = {
  async execute() {
    return { kind: 'fail', error: 'items_only: this node runs in item workflows only' }
  },
}

export const itemsOnlyExecutors = (): Record<string, NodeExecutor> =>
  Object.fromEntries(Object.entries(NODE_MANIFEST).filter(([, s]) => s.items && !s.subNode).map(([k]) => [k, itemsOnly]))
