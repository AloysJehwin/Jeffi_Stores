import type { Period } from '@/lib/overview/period'
import { STORE_TZ, type Cube, type Dim, type Measure, type TimeCol } from './catalog/types'
import type { FilterSpec, Grain } from './types'

// Turns a checked query plan into SQL. Fragments come only from the catalog; every user value is a bind
// parameter. One statement per (cube, time column, filters) group and period.

export type Step = Exclude<Grain, 'auto'>

export interface Sql {
  text: string
  values: unknown[]
}

class Params {
  values: unknown[] = []
  add(v: unknown) {
    this.values.push(v)
    return `$${this.values.length}`
  }
}

const local = (t: TimeCol) => (t.type === 'ts' ? `(${t.sql} AT TIME ZONE ${STORE_TZ})` : `(${t.sql})::timestamp`)

/** Bucket key as text, the same strings ranges.bucketKeys makes. Null when a date column cannot bucket by the hour. */
export function bucketExpr(t: TimeCol, grain: Step): string | null {
  const l = local(t)
  if (t.type === 'date' && (grain === 'hour' || grain === 'hour_of_day' || grain === 'weekday_hour')) return null
  switch (grain) {
    case 'hour':
      return `to_char(date_trunc('hour', ${l}), 'YYYY-MM-DD"T"HH24:00')`
    case 'day':
      return `to_char(${l}, 'YYYY-MM-DD')`
    case 'weekday':
      return `(EXTRACT(ISODOW FROM ${l})::int)::text`
    case 'hour_of_day':
      return `(EXTRACT(HOUR FROM ${l})::int)::text`
    case 'weekday_hour':
      return `(EXTRACT(ISODOW FROM ${l})::int)::text || '-' || (EXTRACT(HOUR FROM ${l})::int)::text`
    default:
      return `to_char(date_trunc('${grain}', ${l}), 'YYYY-MM-DD')`
  }
}

export function rangeCond(t: TimeCol, p: Period, params: Params): string {
  const from = params.add(p.from)
  const to = params.add(p.to)
  if (t.type === 'date') return `${t.sql} >= ${from}::date AND ${t.sql} <= ${to}::date`
  return `${t.sql} >= (${from}::date)::timestamp AT TIME ZONE ${STORE_TZ} AND ${t.sql} < (${to}::date + 1)::timestamp AT TIME ZONE ${STORE_TZ}`
}

const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`)

export function filterCond(dim: Dim, f: FilterSpec, params: Params): string {
  const e = `(${dim.sql})`
  switch (f.op) {
    case 'is':
      return `${e}::text = ANY(${params.add(f.values)}::text[])`
    case 'is_not':
      return `COALESCE(${e}::text, '') <> ALL(${params.add(f.values)}::text[])`
    case 'contains':
      return `${e}::text ILIKE ${params.add(`%${likeEscape(f.values[0] ?? '')}%`)}`
    default: {
      const op = { gt: '>', gte: '>=', lt: '<', lte: '<=' }[f.op]
      const cast = dim.kind === 'date' ? 'date' : 'numeric'
      return `${e}::${cast} ${op} ${params.add(f.values[0])}::${cast}`
    }
  }
}

export interface GroupPlan {
  cube: Cube
  measures: Measure[]
  /** The measures' time column; null for snapshot measures. */
  time: string | null
  period: Period
  filters: FilterSpec[]
  /** Group rows into time buckets (column k). */
  grain?: Step
  /** Group rows by a dimension: column k without a grain, column s beside a grain. */
  dim?: string
  /** Only these dimension keys (the top keys an earlier statement chose). */
  keys?: string[]
  /** Top-N by the first measure, for a dimension without a grain. */
  limit?: number
}

/** Rows: g = 1 on the one total row (GROUPING SETS), k / s / nm keys and names, m0.. the measures. */
export function compileGroup(plan: GroupPlan): Sql {
  const { cube, measures } = plan
  const params = new Params()
  const joins = new Set<string>()
  const need = (ks?: string[]) => ks?.forEach((k) => joins.add(k))
  measures.forEach((m) => need(m.joins))

  const where: string[] = []
  if (cube.where) where.push(`(${cube.where})`)
  const t = plan.time ? cube.time[plan.time] : null
  if (t) where.push(rangeCond(t, plan.period, params))
  for (const f of plan.filters) {
    const d = cube.dims[f.dim]
    if (!d) continue
    need(d.joins)
    where.push(filterCond(d, f, params))
  }

  const groupExprs: string[] = []
  const select: string[] = []
  let having = ''
  const bucket = plan.grain && t ? bucketExpr(t, plan.grain) : null
  if (bucket) {
    select.push(`${bucket} AS k`)
    groupExprs.push(bucket)
  }
  const dim = plan.dim ? cube.dims[plan.dim] : undefined
  if (dim) {
    need(dim.joins)
    const key = `(${dim.sql})::text`
    select.push(`${key} AS ${bucket ? 's' : 'k'}`)
    groupExprs.push(key)
    if (dim.name) select.push(`MAX((${dim.name})::text) AS nm`)
    if (plan.keys) {
      const keys = params.add(plan.keys)
      // By group the total stays that of every group, so what lies past the keys is the rest (Others, a share of the whole).
      if (bucket) where.push(`${key} = ANY(${keys}::text[])`)
      else having = `GROUPING(${key}) = 1 OR ${key} = ANY(${keys}::text[])`
    }
  }
  measures.forEach((m, i) => select.push(`(${m.expr}) AS m${i}`))
  const grouped = groupExprs.length > 0
  if (grouped) select.unshift(`GROUPING(${groupExprs[0]}) AS g`)

  const from = [cube.from, ...Object.entries(cube.joins ?? {}).filter(([k]) => joins.has(k)).map(([, j]) => j)].join('\n')
  let text = `SELECT ${select.join(', ')}\nFROM ${from}`
  if (where.length) text += `\nWHERE ${where.join('\n  AND ')}`
  if (grouped) {
    text += `\nGROUP BY GROUPING SETS ((${groupExprs.join(', ')}), ())`
    if (having) text += `\nHAVING ${having}`
    // The total row first, so a LIMIT never cuts it.
    if (dim && !bucket) text += `\nORDER BY g DESC, m0 DESC NULLS LAST, k\nLIMIT ${params.add((plan.limit ?? 10) + 1)}`
  }
  return { text, values: params.values }
}
