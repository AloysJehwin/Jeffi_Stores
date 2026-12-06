import { NODE_MANIFEST } from '../node-manifest'
import { NODE_EXECUTORS } from '../nodes'
import type { NodeExecutor } from '../nodes/types'
import { CHECKS } from './checks'
import type { NodeModule } from './contract'
import { DRY } from './dry'
import { hooksOf } from './hooks'

// Server side of the node library: spec + executor + hooks + dry + check per type. The engine reaches executors only here.

function build(): Record<string, NodeModule> {
  const out: Record<string, NodeModule> = {}
  for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
    const executor = NODE_EXECUTORS[type]
    if (!executor) continue
    out[type] = { type, spec, executor, hooks: hooksOf(type), ...(DRY[type] ? { dry: DRY[type] } : {}), ...(CHECKS[type] ? { check: CHECKS[type] } : {}) }
  }
  return out
}

let built: Record<string, NodeModule> | null = null
const table = () => (built ??= build())

/** Built on first use: executors import the engine, which imports this file. */
export const NODE_LIBRARY: Record<string, NodeModule> = new Proxy({} as Record<string, NodeModule>, {
  get: (_t, k) => (typeof k === 'string' ? table()[k] : undefined),
  has: (_t, k) => typeof k === 'string' && k in table(),
  ownKeys: () => Reflect.ownKeys(table()),
  getOwnPropertyDescriptor: (_t, k) => (typeof k === 'string' && k in table() ? { enumerable: true, configurable: true, value: table()[k] } : undefined),
})

export const nodeModule = (type: string): NodeModule | null => (Object.prototype.hasOwnProperty.call(table(), type) ? table()[type] : null)
export const executorOf = (type: string): NodeExecutor | null => nodeModule(type)?.executor ?? null
