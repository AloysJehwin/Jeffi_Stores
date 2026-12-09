import { switchRuleNames } from '../node-manifest/logic'
import type { NodeExecutor } from './types'

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase()
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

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
    case 'not_contains':
      return !(b !== '' && a.includes(b))
    case 'starts_with':
      return b !== '' && a.startsWith(b)
    case 'ends_with':
      return b !== '' && a.endsWith(b)
    case 'regex': {
      const pattern = String(other ?? '').trim()
      if (!pattern || pattern.length > 200) return false
      try {
        return new RegExp(pattern, 'i').test(String(value ?? '').slice(0, 1000))
      } catch {
        return false
      }
    }
    case 'empty':
      return a === ''
    case 'not_empty':
      return a !== ''
    case 'is_true':
      return a === 'true' || a === '1' || a === 'yes'
    case 'is_false':
      return a === 'false' || a === '0' || a === 'no'
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const x = Number(a)
      const y = Number(b)
      if (a === '' || b === '' || !Number.isFinite(x) || !Number.isFinite(y)) return false
      return op === 'gt' ? x > y : op === 'gte' ? x >= y : op === 'lt' ? x < y : x <= y
    }
    default:
      return false
  }
}

export interface ConditionRow {
  left: unknown
  op: string
  right: unknown
}

/** The condition rows as saved: a list of { left, op, right } (or the JSON text of one). Anything else is no rows. */
export function conditionRows(raw: unknown): ConditionRow[] {
  let v = raw
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      return []
    }
  }
  if (!Array.isArray(v)) return []
  return v.filter(isObj).map(r => ({ left: r.left, op: typeof r.op === 'string' && r.op ? r.op : 'equals', right: r.right }))
}

/** Whether the rows hold together: all of them (AND, the default) or any one (OR). No rows hold nothing. */
export function conditionsHold(rows: ConditionRow[], combinator: unknown): boolean {
  if (!rows.length) return false
  const test = (r: ConditionRow) => compare(r.op, r.left, r.right)
  return combinator === 'or' ? rows.some(test) : rows.every(test)
}

export const logicIf: NodeExecutor = {
  async execute(ctx) {
    // Rows when the node has them; a node saved before conditions existed still carries its one value, operator and compare-with.
    if (Array.isArray(ctx.config.conditions) || typeof ctx.config.conditions === 'string') {
      const rows = conditionRows(ctx.config.conditions)
      const hit = conditionsHold(rows, ctx.config.combinator)
      return { kind: 'next', port: hit ? 'true' : 'false', output: { value: String(rows[0]?.left ?? ''), result: hit } }
    }
    const hit = compare(String(ctx.config.op ?? 'equals'), ctx.config.value, ctx.config.compare)
    return { kind: 'next', port: hit ? 'true' : 'false', output: { value: String(ctx.config.value ?? ''), result: hit } }
  },
}

/** Rules mode: the first rule whose conditions hold. The exit names come from the node as written, the conditions from the rendered config. */
function switchByRules(ctx: Parameters<NodeExecutor['execute']>[0]) {
  const raw = (ctx.node?.config ?? {}) as Record<string, unknown>
  const rendered: unknown[] = Array.isArray(ctx.config.rules) ? ctx.config.rules : []
  const names = (Array.isArray(raw.rules) ? (raw.rules as unknown[]) : rendered).map((r, i) => {
    const n = isObj(r) ? r.name : undefined
    return typeof n === 'string' && n.trim() ? n.trim() : `rule_${i + 1}`
  })
  const hit = rendered.findIndex(r => isObj(r) && conditionsHold(conditionRows(r.conditions), r.combinator))
  const port = hit >= 0 ? names[hit] : 'default'
  return { kind: 'next' as const, port, output: { matched: port, rules: switchRuleNames(raw).filter(p => p !== 'default').length } }
}

export const logicSwitch: NodeExecutor = {
  async execute(ctx) {
    // `mode` is read as saved: a Switch from before rules existed has none and keeps matching a value against its cases.
    if (ctx.node?.config?.mode === 'rules') return switchByRules(ctx)
    // Exits are the cases as written on the canvas; a templated case is compared after rendering.
    const rendered: unknown[] = Array.isArray(ctx.config.cases) ? ctx.config.cases : []
    const raw: unknown[] = Array.isArray(ctx.node?.config?.cases) ? (ctx.node.config.cases as unknown[]) : rendered
    const value = norm(ctx.config.value)
    const i = raw.findIndex((c, n) => typeof c === 'string' && c.trim() !== '' && String(rendered[n] ?? c).trim().toLowerCase() === value)
    const port = i >= 0 ? String(raw[i]).trim() : 'default'
    return { kind: 'next', port, output: { value: String(ctx.config.value ?? ''), matched: port } }
  },
}

export const setValues: NodeExecutor = {
  async execute(ctx) {
    if (ctx.config.mode === 'json') {
      let v: unknown = ctx.config.json
      if (typeof v === 'string') {
        try {
          v = JSON.parse(v)
        } catch {
          return { kind: 'fail', error: 'invalid_json' }
        }
      }
      if (!isObj(v)) return { kind: 'fail', error: 'json_must_be_an_object' }
      const values = Object.fromEntries(Object.entries(v).filter(([k]) => k.trim() && !BLOCKED_KEYS.has(k)))
      return { kind: 'next', port: 'out', vars: values, output: { ...values } }
    }
    const values = (isObj(ctx.config.values) ? ctx.config.values : {}) as Record<string, unknown>
    return { kind: 'next', port: 'out', vars: values, output: { ...values } }
  },
}

export const endNode: NodeExecutor = {
  async execute(ctx) {
    const outcome = String(ctx.config.outcome || 'done').slice(0, 80)
    const result = isObj(ctx.config.result) ? { ...ctx.config.result } : null
    return result && Object.keys(result).length ? { kind: 'end', outcome, result } : { kind: 'end', outcome }
  },
}
