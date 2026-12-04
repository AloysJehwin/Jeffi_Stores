import { nodePorts } from '../node-manifest'
import type { NodeExecutor } from './types'

// The engine runs both nodes itself (engine/drive.ts: it forks and joins branches); these executors are what a run
// outside any fork would see, and what the conformance suite calls.

export const flowParallel: NodeExecutor = {
  async execute(ctx) {
    const branches = nodePorts(ctx.node)
    return { kind: 'next', port: branches[0] ?? 'a', output: { branches } }
  },
}

export const flowMerge: NodeExecutor = {
  async execute() {
    return { kind: 'next', port: 'out', output: { branches: {} } }
  },
}
