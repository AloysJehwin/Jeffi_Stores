import 'server-only'
import type { PoolClient } from 'pg'
import { withTransaction } from '@/lib/shared/db'
import { istToday, parsePeriod, type Period } from '@/lib/overview/period'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { CATALOG, canUseDim, canUseMeasure } from './catalog'
import type { Cube, Measure } from './catalog/types'
import { compileGroup, type Step } from './compile'
import { checkFilters, checkSeries } from './layout'
import { bucketKeys, comparePeriod, effectiveGrain } from './ranges'
import { DEFAULT_LIMIT, GRAINS, MAX_LIMIT, MAX_SERIES, type Compare, type FilterSpec, type Grain, type ResultSeries, type SeriesSpec, type WidgetQuery, type WidgetResult } from './types'

// Runs a widget query: checks every id against the catalog and the caller's scopes, groups the series by
// cube, and runs one read-only statement per group and period.

export class QueryError extends Error {
  constructor(public code: 'bad_request' | 'forbidden') {
    super(code)
  }
}

interface Caller {
  role: string
  scopes: string[]
}

const SPLIT_TOP = 6
const NUMERIC_OPS = new Set(['gt', 'gte', 'lt', 'lte'])

/** Checks and normalises a query body; throws QueryError. `today` is the store's day (India's when not given). */
export function checkQuery(raw: unknown, caller: Caller, today?: string): WidgetQuery {
  if (!raw || typeof raw !== 'object') throw new QueryError('bad_request')
  const r = raw as Record<string, unknown>
  const series = checkSeries(r.series)
  if (!series.length) throw new QueryError('bad_request')
  for (const s of series) {
    if (!CATALOG.measures[s.measure]) throw new QueryError('bad_request')
    if (!canUseMeasure(caller.role, caller.scopes, s.measure)) throw new QueryError('forbidden')
  }
  const cubes = [...new Set(series.map((s) => CATALOG.measures[s.measure].cube))].map((id) => CATALOG.cubes[id])
  const okFilter = (cube: Cube, f: FilterSpec) => {
    const d = cube.dims[f.dim]
    if (!d) return false
    if (!canUseDim(caller.role, caller.scopes, cube.id, f.dim)) throw new QueryError('forbidden')
    if (NUMERIC_OPS.has(f.op)) return d.kind === 'number' || d.kind === 'date'
    if (f.op === 'contains') return d.kind === 'text'
    return true
  }
  // Series filters must fit their own cube; widget filters apply where their dimension exists.
  for (const s of series) {
    const cube = CATALOG.cubes[CATALOG.measures[s.measure].cube]
    if (s.filters?.some((f) => !okFilter(cube, f))) throw new QueryError('bad_request')
  }
  const filters = checkFilters(r.filters).filter((f) => cubes.some((c) => fits(c, f) && okFilter(c, f)))

  let dim: string | undefined
  if (typeof r.dim === 'string' && r.dim) {
    if (!cubes.every((c) => c.dims[r.dim as string])) throw new QueryError('bad_request')
    if (!cubes.every((c) => canUseDim(caller.role, caller.scopes, c.id, r.dim as string))) throw new QueryError('forbidden')
    dim = r.dim
  }
  const grain = GRAINS.includes(r.grain as Grain) ? (r.grain as Grain) : undefined
  const period = parsePeriod(typeof r.from === 'string' ? r.from : null, typeof r.to === 'string' ? r.to : null, today)
  const compare = (['none', 'previous', 'year'] as Compare[]).includes(r.compare as Compare) ? (r.compare as Compare) : 'none'
  const limit = typeof r.limit === 'number' && Number.isInteger(r.limit) ? Math.min(Math.max(r.limit, 1), MAX_LIMIT) : DEFAULT_LIMIT
  const split = r.split === true && !!grain && !!dim && series.length === 1
  return { series: series.slice(0, MAX_SERIES), dim, grain, from: period.from, to: period.to, compare, filters, limit, split }
}

const num = (v: unknown) => (v == null ? null : Number(v))

interface Group {
  cube: Cube
  time: string | null
  filters: FilterSpec[]
  items: { index: number; measure: Measure }[]
}

/** The cube with its dimensions as a store outside India counts them. */
const cubeAbroad = (c: Cube): Cube => ({ ...c, dims: Object.fromEntries(Object.entries(c.dims).map(([id, d]) => [id, d.abroad ? { ...d, sql: d.abroad } : d])) })

function groupSeries(q: WidgetQuery, india: boolean): Group[] {
  const groups = new Map<string, Group>()
  q.series.forEach((s, index) => {
    const measure = CATALOG.measures[s.measure]
    const cube = india ? CATALOG.cubes[measure.cube] : cubeAbroad(CATALOG.cubes[measure.cube])
    const filters = [...(q.filters ?? []).filter((f) => fits(cube, f)), ...(s.filters ?? [])]
    const key = `${cube.id}|${measure.time}|${JSON.stringify(filters)}`
    if (!groups.has(key)) groups.set(key, { cube, time: measure.time, filters, items: [] })
    groups.get(key)!.items.push({ index, measure })
  })
  return [...groups.values()]
}

type Row = Record<string, unknown>
/** A card's filter applies where its field exists; one of a list only to its own cube. */
const fits = (cube: Cube, f: FilterSpec) => !!cube.dims[f.dim] && (!f.cube || f.cube === cube.id)

type Exec = (text: string, values: unknown[]) => Promise<Row[]>

async function runGroup(exec: Exec, g: Group, period: Period, opts: { grain?: Step; dim?: string; keys?: string[]; limit?: number }) {
  // Snapshot measures ignore the range; a time chart cannot bucket them.
  const grain = g.time ? opts.grain : undefined
  const sql = compileGroup({ cube: g.cube, measures: g.items.map((i) => i.measure), time: g.time, period, filters: g.filters, ...opts, grain })
  const rows = await exec(sql.text, sql.values)
  const grouped = !!grain || !!opts.dim
  const total = grouped ? rows.find((r) => Number(r.g) === 1) : rows[0]
  return { rows: grouped ? rows.filter((r) => Number(r.g) !== 1) : [], total, bucketed: !!grain && rows.some((r) => 'k' in r) }
}

function seriesBase(s: SeriesSpec, index: number, m: Measure): Omit<ResultSeries, 'total' | 'compareTotal' | 'values'> {
  return { key: `s${index}`, measure: m.id, label: s.label ?? '', format: m.format, better: m.better ?? 'up' }
}

export async function runQuery(q: WidgetQuery, exec: Exec, india = true): Promise<WidgetResult> {
  const period: Period = { from: q.from, to: q.to }
  const cmp = comparePeriod(period, q.compare)
  const groups = groupSeries(q, india)
  const out: ResultSeries[] = new Array(q.series.length)
  const base = { from: period.from, to: period.to, ...(cmp ? { compareFrom: cmp.from, compareTo: cmp.to } : {}) }

  // Totals (tiles, numbers, progress, funnels).
  if (!q.grain && !q.dim) {
    for (const g of groups) {
      const cur = await runGroup(exec, g, period, {})
      const prev = cmp && g.time ? await runGroup(exec, g, cmp, {}) : null
      for (const [j, it] of g.items.entries()) {
        out[it.index] = { ...seriesBase(q.series[it.index], it.index, it.measure), total: num(cur.total?.[`m${j}`]), compareTotal: prev ? num(prev.total?.[`m${j}`]) : null, values: [] }
      }
    }
    return { ...base, kind: 'total', labels: [], series: out }
  }

  // By dimension: the first group picks the top keys; the rest follow them.
  if (!q.grain && q.dim) {
    let keys: string[] | undefined
    const names: Record<string, string> = {}
    for (const g of groups) {
      const cur = await runGroup(exec, g, period, { dim: q.dim, keys, limit: q.limit })
      if (!keys) keys = cur.rows.map((r) => String(r.k))
      for (const r of cur.rows) if (r.nm != null && String(r.nm) !== String(r.k)) names[String(r.k)] = String(r.nm)
      const prev = cmp && g.time ? await runGroup(exec, g, cmp, { dim: q.dim, keys, limit: q.limit }) : null
      for (const [j, it] of g.items.entries()) {
        const at = (rows: Row[]) => keys!.map((k) => num(rows.find((r) => String(r.k) === k)?.[`m${j}`]))
        out[it.index] = {
          ...seriesBase(q.series[it.index], it.index, it.measure),
          total: num(cur.total?.[`m${j}`]),
          compareTotal: prev ? num(prev.total?.[`m${j}`]) : null,
          values: at(cur.rows),
          ...(prev ? { compareValues: at(prev.rows) } : {}),
        }
      }
    }
    return { ...base, kind: 'dim', labels: keys ?? [], ...(Object.keys(names).length ? { names } : {}), series: out }
  }

  // Over time. A date-only column cannot bucket by the hour, so the whole chart moves up to days.
  let grain = effectiveGrain(q.grain, period)
  if (grain === 'hour' && groups.some((g) => g.time && g.cube.time[g.time].type === 'date')) grain = 'day'
  const labels = bucketKeys(period, grain)
  const cmpLabels = cmp ? bucketKeys(cmp, grain) : []
  const align = (rows: Row[], ks: string[], col: string) => ks.map((k) => num(rows.find((r) => String(r.k) === k)?.[col]))

  if (q.split && q.dim) {
    const g = groups[0]
    const it = g.items[0]
    const top = await runGroup(exec, g, period, { dim: q.dim, limit: SPLIT_TOP })
    const keys = top.rows.map((r) => String(r.k))
    const nameOf = (k: string) => String(top.rows.find((r) => String(r.k) === k)?.nm ?? '')
    const cur = await runGroup(exec, g, period, { grain, dim: q.dim, keys })
    // Each step's whole, the groups past the top ones too: what a share of the step is of.
    const whole = await runGroup(exec, g, period, { grain })
    const series = keys.map((k, i) => ({
      key: `s0:${i}`,
      measure: it.measure.id,
      label: nameOf(k) || k,
      format: it.measure.format,
      better: it.measure.better ?? 'up',
      total: num(top.rows.find((r) => String(r.k) === k)?.m0),
      compareTotal: null,
      values: labels.map((b) => num(cur.rows.find((r) => String(r.k) === b && String(r.s) === k)?.m0)),
    }))
    return { ...base, kind: 'time', grain, labels, series, ...(whole.bucketed && { wholes: align(whole.rows, labels, 'm0') }) }
  }

  for (const g of groups) {
    const cur = await runGroup(exec, g, period, { grain })
    const prev = cmp && g.time ? await runGroup(exec, g, cmp, { grain }) : null
    for (const [j, it] of g.items.entries()) {
      out[it.index] = {
        ...seriesBase(q.series[it.index], it.index, it.measure),
        total: num(cur.total?.[`m${j}`]),
        compareTotal: prev ? num(prev.total?.[`m${j}`]) : null,
        values: cur.bucketed ? align(cur.rows, labels, `m${j}`) : labels.map(() => null),
        ...(prev ? { compareValues: prev.bucketed ? align(prev.rows, cmpLabels, `m${j}`) : cmpLabels.map(() => null) } : {}),
      }
    }
  }
  return { ...base, kind: 'time', grain, labels, series: out }
}

/** Every statement in one read-only transaction with a time limit, so a heavy widget cannot hold the database. */
/** The currency of a card's money when all of it is in one source's own (an ads account's): undefined is the store's,
 * also when the card puts it beside the store's own money. */
export async function ownCurrency(q: WidgetQuery, exec: Exec): Promise<string | undefined> {
  const cubes = new Set(q.series.map((s) => CATALOG.measures[s.measure]).flatMap((m) => (m?.format === 'money' ? [m.cube] : [])))
  const sqls = new Set([...cubes].map((c) => CATALOG.cubes[c]?.currency))
  if (!cubes.size || sqls.has(undefined)) return undefined
  const codes = new Set<unknown>()
  for (const sql of sqls) codes.add(Object.values((await exec(sql!, []))[0] ?? {})[0])
  const [code] = codes
  return codes.size === 1 && typeof code === 'string' && /^[A-Z]{3}$/.test(code) ? code : undefined
}

export async function runWidgetQuery(raw: unknown, caller: Caller): Promise<WidgetResult> {
  const { isIndia, timeZone } = await getStoreRegion().catch(() => INDIA_REGION)
  const q = checkQuery(raw, caller, istToday(new Date(), timeZone))
  return withTransaction(async (client: PoolClient) => {
    await client.query('SET TRANSACTION READ ONLY')
    await client.query(`SET LOCAL statement_timeout = '15s'`)
    const exec: Exec = async (text, values) => (await client.query(text, values)).rows
    const r = await runQuery(q, exec, isIndia)
    const currency = await ownCurrency(q, exec)
    return currency ? { ...r, currency } : r
  })
}
