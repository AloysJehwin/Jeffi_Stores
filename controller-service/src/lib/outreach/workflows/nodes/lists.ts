import { resolvePath } from '../template'
import { CONDITION_OPS } from '../node-manifest/lists'
import type { NodeResult } from '../types'
import type { NodeExecutor } from './types'

export const MAX_LIST_ITEMS = 10_000
export const MAX_LIST_BYTES = 1_000_000

const OPS: ReadonlySet<string> = new Set(CONDITION_OPS.map(o => o.value))
const fail = (error: string): NodeResult => ({ kind: 'next', port: 'error', output: { ok: false, error } })
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** A list value: an array, or text holding a JSON array (a plain {{path}} renders as text). Null with the reason when it is not one. */
export function toList(raw: unknown): { items: unknown[] } | { error: string } {
  let v = raw
  if (typeof v === 'string') {
    const s = v.trim()
    if (!s.startsWith('[')) return { error: 'not_a_list' }
    try {
      v = JSON.parse(s)
    } catch {
      return { error: 'invalid_json' }
    }
  }
  if (!Array.isArray(v)) return { error: 'not_a_list' }
  if (v.length > MAX_LIST_ITEMS) return { error: 'too_many_items' }
  try {
    if (JSON.stringify(v).length > MAX_LIST_BYTES) return { error: 'list_too_large' }
  } catch {
    return { error: 'not_serialisable' }
  }
  return { items: v }
}

/** The field at a path (empty path: the item itself). */
export const fieldOf = (item: unknown, path: string): unknown => (path ? resolvePath(item, path) : item)

const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)
const blank = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (isObj(v) && Object.keys(v).length === 0)
const text = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))
const same = (a: unknown, b: unknown): boolean => {
  const x = num(a)
  const y = num(b)
  return Number.isFinite(x) && Number.isFinite(y) ? x === y : text(a).toLowerCase() === text(b).toLowerCase()
}

export interface Condition {
  field: string
  op: string
  value?: unknown
}

/** The conditions as saved (a list of rows); rows with an unknown operator or no field are dropped. */
export function conditionsOf(raw: unknown): Condition[] {
  let v = raw
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v)
    } catch {
      return []
    }
  }
  if (!Array.isArray(v)) return []
  return v.filter((c): c is Condition => isObj(c) && typeof c.op === 'string' && OPS.has(c.op)).map(c => ({ field: String(c.field ?? '').trim(), op: c.op, value: c.value }))
}

export function meets(item: unknown, c: Condition): boolean {
  const a = fieldOf(item, c.field)
  switch (c.op) {
    case 'equals':
      return same(a, c.value)
    case 'not_equals':
      return !same(a, c.value)
    case 'contains':
      return Array.isArray(a) ? a.some(x => same(x, c.value)) : text(a).toLowerCase().includes(text(c.value).toLowerCase())
    case 'not_contains':
      return !meets(item, { ...c, op: 'contains' })
    case 'starts_with':
      return text(a).toLowerCase().startsWith(text(c.value).toLowerCase())
    case 'ends_with':
      return text(a).toLowerCase().endsWith(text(c.value).toLowerCase())
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const x = num(a)
      const y = num(c.value)
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false
      return c.op === 'gt' ? x > y : c.op === 'gte' ? x >= y : c.op === 'lt' ? x < y : x <= y
    }
    case 'exists':
      return a !== undefined && a !== null
    case 'not_exists':
      return a === undefined || a === null
    case 'empty':
      return blank(a)
    case 'not_empty':
      return !blank(a)
    default:
      return false
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean)
const stable = (v: unknown): string => {
  try {
    return JSON.stringify(v, (_k, x) => (isObj(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x)) ?? 'undefined'
  } catch {
    return String(v)
  }
}
const withList = (items: unknown[], extra: Record<string, unknown> = {}) => ({ ok: true, items, count: items.length, ...extra })
const list = (items: unknown[], extra?: Record<string, unknown>): NodeResult => ({ kind: 'next', port: 'out', output: withList(items, extra) })

/** Parses `config[key]` as a list, then runs `fn`; a problem leaves by "error". */
function listNode(key: string, fn: (items: unknown[], config: Record<string, any>) => NodeResult | Promise<NodeResult>): NodeExecutor {
  return {
    async execute(ctx) {
      const l = toList(ctx.config[key])
      if ('error' in l) return fail(l.error)
      try {
        return await fn(l.items, ctx.config)
      } catch (e) {
        return fail((e as Error)?.message?.slice(0, 200) || 'error')
      }
    },
  }
}

const matcher = (config: Record<string, any>) => {
  const conds = conditionsOf(config.conditions)
  if (!conds.length) return null
  const any = config.match === 'any'
  return (item: unknown) => (any ? conds.some(c => meets(item, c)) : conds.every(c => meets(item, c)))
}

export const listFilter = listNode('items', (items, config) => {
  const keep = matcher(config)
  if (!keep) return fail('no_conditions')
  const out = items.filter(keep)
  return list(out, { removed: items.length - out.length })
})

export const listFind = listNode('items', (items, config) => {
  const keep = matcher(config)
  if (!keep) return fail('no_conditions')
  const index = items.findIndex(keep)
  if (index < 0) return { kind: 'next', port: 'not_found', output: { ok: true, found: false, count: 0 } }
  return { kind: 'next', port: 'found', output: { ok: true, found: true, item: items[index], index, count: 1 } }
})

export const listSort = listNode('items', (items, config) => {
  const path = String(config.field ?? '').trim()
  const mode = config.as === 'number' || config.as === 'text' ? config.as : 'auto'
  const dir = config.order === 'desc' ? -1 : 1
  const keyed = items.map(item => ({ item, v: fieldOf(item, path) }))
  const cmp = (a: unknown, b: unknown): number => {
    const an = a === undefined || a === null
    const bn = b === undefined || b === null
    if (an || bn) return an && bn ? 0 : an ? 1 : -1 // empty values last, whichever way it sorts
    const x = num(a)
    const y = num(b)
    if (mode !== 'text' && Number.isFinite(x) && Number.isFinite(y)) return (x - y) * dir
    if (mode === 'number') return Number.isFinite(x) ? -1 : Number.isFinite(y) ? 1 : 0
    return text(a).localeCompare(text(b)) * dir
  }
  return list(keyed.sort((p, q) => cmp(p.v, q.v)).map(k => k.item))
})

export const listLimit = listNode('items', (items, config) => {
  const n = Number(config.count)
  const skip = config.skip === undefined || config.skip === '' ? 0 : Number(config.skip)
  if (!Number.isInteger(n) || n < 0) return fail('invalid_count')
  if (!Number.isInteger(skip) || skip < 0) return fail('invalid_skip')
  const rest = items.slice(skip)
  return list(config.from === 'last' ? rest.slice(Math.max(0, rest.length - n)) : rest.slice(0, n))
})

export const listDedupe = listNode('items', (items, config) => {
  const fields = strings(config.fields)
  const keyOf = (item: unknown) => stable(fields.length ? fields.map(f => fieldOf(item, f)) : item)
  const seen = new Set<string>()
  const last = config.keep === 'last'
  const order = last ? [...items].reverse() : items
  const kept = order.filter(item => {
    const k = keyOf(item)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
  const out = last ? kept.reverse() : kept
  return list(out, { removed: items.length - out.length })
})

export const listAggregate = listNode('items', (items, config) => {
  const field = String(config.field ?? '').trim()
  const groupBy = String(config.groupBy ?? '').trim()
  const groups = new Map<string, { key: unknown; count: number; nums: number[] }>()
  for (const item of items) {
    const key = groupBy ? (fieldOf(item, groupBy) ?? null) : null
    const id = stable(key)
    let g = groups.get(id)
    if (!g) groups.set(id, (g = { key, count: 0, nums: [] }))
    g.count++
    if (field) {
      const n = num(fieldOf(item, field))
      if (Number.isFinite(n)) g.nums.push(n)
    }
  }
  const rows = [...groups.values()].map(g => {
    const row: Record<string, unknown> = { ...(groupBy ? { key: g.key } : {}), count: g.count }
    if (field) {
      const sum = g.nums.reduce((a, b) => a + b, 0)
      Object.assign(row, { sum, min: g.nums.length ? Math.min(...g.nums) : null, max: g.nums.length ? Math.max(...g.nums) : null, average: g.nums.length ? sum / g.nums.length : null })
    }
    return row
  })
  if (!groupBy && !rows.length) rows.push({ count: 0, ...(field ? { sum: 0, min: null, max: null, average: null } : {}) })
  return { kind: 'next', port: 'out', output: { ok: true, items: rows, count: rows.length, ...(groupBy ? {} : { stats: rows[0] }) } }
})

export const listSplitOut: NodeExecutor = {
  async execute(ctx) {
    const field = String(ctx.config.field ?? '').trim()
    if (!field) return fail('no_field')
    let source = ctx.config.source
    if (typeof source === 'string') {
      const s = source.trim()
      if (!s.startsWith('[') && !s.startsWith('{')) return fail('not_a_list')
      try {
        source = JSON.parse(s)
      } catch {
        return fail('invalid_json')
      }
    }
    let out: unknown[]
    if (Array.isArray(source)) out = source.flatMap(item => { const v = fieldOf(item, field); return Array.isArray(v) ? v : v == null ? [] : [v] })
    else if (isObj(source)) {
      const v = fieldOf(source, field)
      if (!Array.isArray(v)) return fail('field_is_not_a_list')
      out = v
    } else return fail('not_a_list')
    const l = toList(out)
    return 'error' in l ? fail(l.error) : list(l.items)
  },
}

const combine = (a: unknown, b: unknown): unknown => (isObj(a) && isObj(b) ? { ...a, ...b } : b === undefined ? a : b)

export const listMerge: NodeExecutor = {
  async execute(ctx) {
    const a = toList(ctx.config.a)
    const b = toList(ctx.config.b)
    if ('error' in a) return fail(`first_${a.error}`)
    if ('error' in b) return fail(`second_${b.error}`)
    const mode = String(ctx.config.mode ?? 'append')
    let out: unknown[]
    if (mode === 'append') out = [...a.items, ...b.items]
    else if (mode === 'position') out = Array.from({ length: Math.max(a.items.length, b.items.length) }, (_, i) => combine(a.items[i], b.items[i]))
    else if (mode === 'inner' || mode === 'left') {
      const keyA = String(ctx.config.keyA ?? '').trim()
      const keyB = String(ctx.config.keyB ?? '').trim() || keyA
      if (!keyA) return fail('no_key')
      const byKey = new Map<string, unknown>()
      for (const item of b.items) {
        const k = fieldOf(item, keyB)
        if (k != null && !byKey.has(text(k))) byKey.set(text(k), item)
      }
      out = []
      for (const item of a.items) {
        const k = fieldOf(item, keyA)
        const hit = k == null ? undefined : byKey.get(text(k))
        if (hit !== undefined) out.push(combine(item, hit))
        else if (mode === 'left') out.push(item)
      }
    } else return fail('unknown_mode')
    const l = toList(out)
    return 'error' in l ? fail(l.error) : list(l.items)
  },
}

export const listCompare: NodeExecutor = {
  async execute(ctx) {
    const before = toList(ctx.config.before)
    const after = toList(ctx.config.after)
    if ('error' in before) return fail(`earlier_${before.error}`)
    if ('error' in after) return fail(`current_${after.error}`)
    const key = String(ctx.config.key ?? '').trim()
    if (!key) return fail('no_key')
    const index = (items: unknown[]) => {
      const m = new Map<string, unknown>()
      for (const item of items) {
        const k = fieldOf(item, key)
        if (k != null) m.set(text(k), item)
      }
      return m
    }
    const was = index(before.items)
    const now = index(after.items)
    const added: unknown[] = []
    const changed: { key: string; before: unknown; after: unknown }[] = []
    for (const [k, item] of now) {
      if (!was.has(k)) added.push(item)
      else if (stable(was.get(k)) !== stable(item)) changed.push({ key: k, before: was.get(k), after: item })
    }
    const removed = [...was].filter(([k]) => !now.has(k)).map(([, item]) => item)
    return { kind: 'next', port: 'out', output: { ok: true, added, removed, changed, changes: added.length + removed.length + changed.length } }
  },
}
