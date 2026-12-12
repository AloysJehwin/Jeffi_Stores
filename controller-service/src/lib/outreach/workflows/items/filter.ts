// n8n filter conditions (If, Filter, Switch): operands arrive already evaluated for the item.

import { DateTime } from 'luxon'
import { NodeError } from './errors'

export type FilterType = 'string' | 'number' | 'dateTime' | 'boolean' | 'array' | 'object'

export interface FilterCondition {
  id?: string
  leftValue: unknown
  rightValue?: unknown
  operator: { type: FilterType; operation: string; singleValue?: boolean }
}

export interface FilterValue {
  options?: { caseSensitive?: boolean; leftValue?: string; typeValidation?: 'strict' | 'loose' }
  conditions?: FilterCondition[]
  combinator?: 'and' | 'or'
}

export interface FilterOpts {
  ignoreCase?: boolean
  looseTypeValidation?: boolean
}

type Op = { value: string; label: string; singleValue?: boolean }
const exists: Op[] = [
  { value: 'exists', label: 'exists', singleValue: true },
  { value: 'notExists', label: 'does not exist', singleValue: true },
]
const emptiness: Op[] = [
  { value: 'empty', label: 'is empty', singleValue: true },
  { value: 'notEmpty', label: 'is not empty', singleValue: true },
]

/** The operators the editor offers per type, in n8n's order. */
export const FILTER_OPERATORS: Record<FilterType, Op[]> = {
  string: [
    ...exists,
    ...emptiness,
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
    { value: 'contains', label: 'contains' },
    { value: 'notContains', label: 'does not contain' },
    { value: 'startsWith', label: 'starts with' },
    { value: 'notStartsWith', label: 'does not start with' },
    { value: 'endsWith', label: 'ends with' },
    { value: 'notEndsWith', label: 'does not end with' },
    { value: 'regex', label: 'matches regex' },
    { value: 'notRegex', label: 'does not match regex' },
  ],
  number: [
    ...exists,
    ...emptiness,
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
    { value: 'gt', label: 'is greater than' },
    { value: 'lt', label: 'is less than' },
    { value: 'gte', label: 'is greater than or equal to' },
    { value: 'lte', label: 'is less than or equal to' },
  ],
  dateTime: [
    ...exists,
    ...emptiness,
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
    { value: 'after', label: 'is after' },
    { value: 'before', label: 'is before' },
    { value: 'afterOrEquals', label: 'is after or equal to' },
    { value: 'beforeOrEquals', label: 'is before or equal to' },
  ],
  boolean: [
    ...exists,
    ...emptiness,
    { value: 'true', label: 'is true', singleValue: true },
    { value: 'false', label: 'is false', singleValue: true },
    { value: 'equals', label: 'is equal to' },
    { value: 'notEquals', label: 'is not equal to' },
  ],
  array: [
    ...exists,
    ...emptiness,
    { value: 'contains', label: 'contains' },
    { value: 'notContains', label: 'does not contain' },
    { value: 'lengthEquals', label: 'length equal to' },
    { value: 'lengthNotEquals', label: 'length not equal to' },
    { value: 'lengthGt', label: 'length greater than' },
    { value: 'lengthLt', label: 'length less than' },
    { value: 'lengthGte', label: 'length greater than or equal to' },
    { value: 'lengthLte', label: 'length less than or equal to' },
  ],
  object: [...exists, ...emptiness],
}

const kindOf = (v: unknown): string => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v === 'object' ? 'object' : typeof v)
const show = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v) ?? String(v))
const wrong = (v: unknown, want: string, where: string): NodeError => new NodeError(`Wrong type: '${show(v)}' is not ${want === 'array' || want === 'object' ? 'an' : 'a'} ${want}`, { description: `It is a ${kindOf(v)}. Turn on "Convert types where required" to convert it.${where}` })

const isNil = (v: unknown): v is null | undefined => v === null || v === undefined

function toDateMs(v: unknown, loose: boolean): number | null {
  if (DateTime.isDateTime(v)) return v.isValid ? v.toMillis() : null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime()
  if (typeof v === 'string') {
    const s = v.trim()
    const dt = [DateTime.fromISO(s, { setZone: true }), ...(loose ? [DateTime.fromRFC2822(s), DateTime.fromSQL(s), DateTime.fromHTTP(s)] : [])].find(d => d.isValid)
    if (dt) return dt.toMillis()
    if (loose) {
      const ms = Date.parse(s)
      return Number.isNaN(ms) ? null : ms
    }
    return null
  }
  if (loose && typeof v === 'number' && Number.isFinite(v)) return v
  return null
}

/** Checks (strict) or converts (loose) a value to the condition's type; null and undefined pass through as null. */
function coerce(type: FilterType, v: unknown, loose: boolean, where: string): unknown {
  if (isNil(v)) return null
  switch (type) {
    case 'string':
      if (typeof v === 'string') return v
      if (!loose) throw wrong(v, 'string', where)
      return typeof v === 'object' ? JSON.stringify(v) : String(v)
    case 'number':
      if (typeof v === 'number' && !Number.isNaN(v)) return v
      if (loose) {
        if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
        if (typeof v === 'boolean') return v ? 1 : 0
      }
      throw wrong(v, 'number', where)
    case 'boolean':
      if (typeof v === 'boolean') return v
      if (loose) {
        if (typeof v === 'string') {
          const s = v.trim().toLowerCase()
          if (s === 'true' || s === '1') return true
          if (s === 'false' || s === '0') return false
        }
        if (v === 1) return true
        if (v === 0) return false
      }
      throw wrong(v, 'boolean', where)
    case 'dateTime': {
      const ms = toDateMs(v, loose)
      if (ms === null) throw wrong(v, 'date', where)
      return ms
    }
    case 'array':
      if (Array.isArray(v)) return v
      if (loose && typeof v === 'string') {
        try {
          const p = JSON.parse(v)
          if (Array.isArray(p)) return p
        } catch {
          /* falls through to the error */
        }
      }
      throw wrong(v, 'array', where)
    case 'object':
      if (kindOf(v) === 'object') return v
      if (loose && typeof v === 'string') {
        try {
          const p = JSON.parse(v)
          if (kindOf(p) === 'object') return p
        } catch {
          /* falls through to the error */
        }
      }
      throw wrong(v, 'object', where)
  }
}

function toRegex(src: unknown, ignoreCase: boolean): RegExp {
  const s = String(src ?? '')
  const m = /^\/([\s\S]*)\/([a-z]*)$/.exec(s)
  try {
    const flags = new Set((m ? m[2] : '').split('').filter(Boolean))
    if (ignoreCase) flags.add('i')
    return new RegExp(m ? m[1] : s, [...flags].join(''))
  } catch (e) {
    throw new NodeError(`Invalid regular expression: ${s}`, { description: e instanceof Error ? e.message : undefined })
  }
}

const sameDeep = (a: unknown, b: unknown, ignoreCase: boolean): boolean => {
  if (ignoreCase && typeof a === 'string' && typeof b === 'string') return a.toLowerCase() === b.toLowerCase()
  if (a === b) return true
  return JSON.stringify(a) === JSON.stringify(b)
}

function isEmpty(type: FilterType, v: unknown): boolean {
  if (isNil(v)) return true
  if (type === 'string') return v === ''
  if (type === 'array') return Array.isArray(v) && v.length === 0
  if (type === 'object') return kindOf(v) === 'object' && Object.keys(v as object).length === 0
  return false
}

function evalCondition(c: FilterCondition, loose: boolean, ignoreCase: boolean, index: number): boolean {
  const { type, operation } = c.operator
  const where = ` [condition ${index}]`
  if (!(type in FILTER_OPERATORS) || !FILTER_OPERATORS[type].some(o => o.value === operation)) throw new NodeError(`Unknown operator "${operation}" for ${type}`, { description: `Condition ${index}` })
  if (operation === 'exists') return !isNil(c.leftValue)
  if (operation === 'notExists') return isNil(c.leftValue)
  const left = coerce(type, c.leftValue, loose, where)
  if (operation === 'empty') return isEmpty(type, left)
  if (operation === 'notEmpty') return !isEmpty(type, left)
  if (type === 'boolean' && (operation === 'true' || operation === 'false')) return left === (operation === 'true')
  const rightType: FilterType = type === 'array' ? (operation.startsWith('length') ? 'number' : 'object') : type
  const right = type === 'array' && !operation.startsWith('length') ? c.rightValue : coerce(rightType, c.rightValue, loose, where)

  if (type === 'string') {
    const norm = (v: unknown) => (typeof v === 'string' && ignoreCase ? v.toLowerCase() : v)
    if (operation === 'regex' || operation === 'notRegex') {
      const hit = typeof left === 'string' && toRegex(right, ignoreCase).test(left)
      return operation === 'regex' ? hit : !hit
    }
    const l = norm(left)
    const r = norm(right)
    if (operation === 'equals') return l === r
    if (operation === 'notEquals') return l !== r
    const ls = typeof l === 'string' ? l : null
    const rs = typeof r === 'string' ? r : ''
    switch (operation) {
      case 'contains': return ls !== null && ls.includes(rs)
      case 'notContains': return ls === null || !ls.includes(rs)
      case 'startsWith': return ls !== null && ls.startsWith(rs)
      case 'notStartsWith': return ls === null || !ls.startsWith(rs)
      case 'endsWith': return ls !== null && ls.endsWith(rs)
      case 'notEndsWith': return ls === null || !ls.endsWith(rs)
    }
  }

  if (type === 'number' || type === 'dateTime') {
    if (operation === 'equals') return left === right
    if (operation === 'notEquals') return left !== right
    if (isNil(left) || isNil(right)) return false
    const a = left as number
    const b = right as number
    switch (operation) {
      case 'gt': case 'after': return a > b
      case 'lt': case 'before': return a < b
      case 'gte': case 'afterOrEquals': return a >= b
      case 'lte': case 'beforeOrEquals': return a <= b
    }
  }

  if (type === 'boolean') return operation === 'equals' ? left === right : left !== right

  if (type === 'array') {
    const arr = Array.isArray(left) ? left : []
    if (operation === 'contains') return arr.some(x => sameDeep(x, right, ignoreCase))
    if (operation === 'notContains') return !arr.some(x => sameDeep(x, right, ignoreCase))
    if (isNil(left) || isNil(right)) return operation === 'lengthNotEquals'
    const n = arr.length
    const r = right as number
    switch (operation) {
      case 'lengthEquals': return n === r
      case 'lengthNotEquals': return n !== r
      case 'lengthGt': return n > r
      case 'lengthLt': return n < r
      case 'lengthGte': return n >= r
      case 'lengthLte': return n <= r
    }
  }
  throw new NodeError(`Unknown operator "${operation}" for ${type}`, { description: `Condition ${index}` })
}

/** True when the conditions hold (and / or). No conditions: true. A wrong type throws unless types are converted (loose). */
export function evaluateFilter(value: FilterValue | null | undefined, opts: FilterOpts = {}): boolean {
  const conditions = value?.conditions ?? []
  if (!conditions.length) return true
  const loose = opts.looseTypeValidation === true || value?.options?.typeValidation === 'loose'
  const ignoreCase = opts.ignoreCase === true || value?.options?.caseSensitive === false
  const results = (fn: (c: FilterCondition, i: number) => boolean) => (value?.combinator === 'or' ? conditions.some(fn) : conditions.every(fn))
  return results((c, i) => evalCondition(c, loose, ignoreCase, i))
}
