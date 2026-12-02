import type { NodeExecutor } from './types'

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase()

/** The If node's comparison; plain strings and numbers, nothing evaluated. */
export function compare(op: string, value: unknown, other: unknown): boolean {
  const a = norm(value)
  const b = norm(other)
  switch (op) {
    case 'equals':
      return a === b
    case 'not_equals':
      return a !== b
    case 'contains':
      return b !== '' && a.includes(b)
    case 'empty':
      return a === ''
    case 'not_empty':
      return a !== ''
    case 'gt':
    case 'lt': {
      const x = Number(a)
      const y = Number(b)
      if (a === '' || b === '' || !Number.isFinite(x) || !Number.isFinite(y)) return false
      return op === 'gt' ? x > y : x < y
    }
    default:
      return false
  }
}

export const logicIf: NodeExecutor = {
  async execute(ctx) {
    const hit = compare(String(ctx.config.op ?? 'equals'), ctx.config.value, ctx.config.compare)
    return { kind: 'next', port: hit ? 'true' : 'false', output: { value: String(ctx.config.value ?? ''), result: hit } }
  },
}

export const logicSwitch: NodeExecutor = {
  async execute(ctx) {
    // Exits are the cases as written on the canvas; a templated case is compared after rendering.
    const rendered: unknown[] = Array.isArray(ctx.config.cases) ? ctx.config.cases : []
    const raw: unknown[] = Array.isArray(ctx.node?.config?.cases) ? (ctx.node.config.cases as unknown[]) : rendered
    const value = norm(ctx.config.value)
    const i = raw.findIndex((c, n) => typeof c === 'string' && c.trim() !== '' && String(rendered[n] ?? c).trim().toLowerCase() === value)
    return { kind: 'next', port: i >= 0 ? String(raw[i]).trim() : 'default', output: { value: String(ctx.config.value ?? '') } }
  },
}

export const setValues: NodeExecutor = {
  async execute(ctx) {
    const values = (ctx.config.values && typeof ctx.config.values === 'object' && !Array.isArray(ctx.config.values) ? ctx.config.values : {}) as Record<string, unknown>
    return { kind: 'next', port: 'out', vars: values, output: { ...values } }
  },
}

export const endNode: NodeExecutor = {
  async execute(ctx) {
    return { kind: 'end', outcome: String(ctx.config.outcome || 'done').slice(0, 80) }
  },
}
