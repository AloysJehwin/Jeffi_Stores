import { isDate } from '@/lib/overview/period'
import { RANGE_PRESETS } from './ranges'
import {
  ALERT_TONES,
  CALCS,
  CARD_ICONS,
  DERIVES,
  GRAINS,
  MAX_ALERTS,
  MAX_EXTRAS,
  MAX_FILTERS,
  MAX_LIMIT,
  MAX_SERIES,
  MAX_WIDGETS,
  WIDGET_TYPES,
  type AlertRule,
  type AreaLayout,
  type Compare,
  type DashboardSettings,
  type FilterOp,
  type FilterSpec,
  type Grain,
  type NumberLook,
  type RangeSpec,
  type SeriesSpec,
  type ShowParts,
  type WidgetConfig,
} from './types'

// Shape checks for what the browser sends: layouts, dashboard settings, filters. Unknown or
// oversized fields are dropped rather than stored. No catalog here, so the editor can use it too.

const FILTER_OPS: FilterOp[] = ['is', 'is_not', 'gt', 'gte', 'lt', 'lte', 'contains']
const COMPARES: Compare[] = ['none', 'previous', 'year']
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/
const MEASURE_RE = /^[a-z][a-z_]*\.[a-z][a-z0-9_]*$/
const DIM_RE = /^[a-z][a-z0-9_]{0,39}$/
/** Chart palette tokens or a #rrggbb colour. */
const COLOR_RE = /^(#[0-9a-fA-F]{6}|[a-z][a-z0-9-]{0,23})$/
/** A page of this admin, never another site. */
const LINK_RE = /^\/admin(\/[A-Za-z0-9_-]+)*(\?[A-Za-z0-9_=&-]*)?$/
const BUILTIN_RE = /^[A-Za-z0-9_.:-]{1,64}$/

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const pick = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : undefined)
const int = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined)
const color = (v: unknown) => (typeof v === 'string' && COLOR_RE.test(v) ? v : undefined)

const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e13 ? v : undefined)

export const isMeasureId = (v: unknown): v is string => typeof v === 'string' && MEASURE_RE.test(v)
export const isCardLink = (v: unknown): v is string => typeof v === 'string' && v.length <= 160 && LINK_RE.test(v)

export function checkFilters(raw: unknown): FilterSpec[] {
  if (!Array.isArray(raw)) return []
  const out: FilterSpec[] = []
  for (const f of raw.slice(0, MAX_FILTERS)) {
    if (!isObj(f) || typeof f.dim !== 'string' || !DIM_RE.test(f.dim)) continue
    const op = pick(f.op, FILTER_OPS)
    if (!op || !Array.isArray(f.values)) continue
    const values = f.values.filter((x): x is string => typeof x === 'string' && x.length <= 120).slice(0, 20)
    if (!values.length) continue
    out.push({ dim: f.dim, op, values: op === 'is' || op === 'is_not' ? values : values.slice(0, 1), ...(typeof f.cube === 'string' && DIM_RE.test(f.cube) && { cube: f.cube }) })
  }
  return out
}

export function checkRange(raw: unknown): RangeSpec | undefined {
  if (!isObj(raw)) return undefined
  if (raw.kind === 'page') return { kind: 'page' }
  if (raw.kind === 'preset') {
    const preset = pick(raw.preset, RANGE_PRESETS)
    return preset ? { kind: 'preset', preset } : undefined
  }
  if (raw.kind === 'custom' && typeof raw.from === 'string' && typeof raw.to === 'string' && isDate(raw.from) && isDate(raw.to)) {
    return raw.from <= raw.to ? { kind: 'custom', from: raw.from, to: raw.to } : { kind: 'custom', from: raw.to, to: raw.from }
  }
  return undefined
}

export function checkSeries(raw: unknown): SeriesSpec[] {
  if (!Array.isArray(raw)) return []
  const out: SeriesSpec[] = []
  for (const s of raw.slice(0, MAX_SERIES)) {
    if (!isObj(s) || !isMeasureId(s.measure)) continue
    const spec: SeriesSpec = { measure: s.measure }
    const label = str(s.label, 60)
    if (label) spec.label = label
    const c = color(s.color)
    if (c) spec.color = c
    const filters = checkFilters(s.filters)
    if (filters.length) spec.filters = filters
    out.push(spec)
  }
  return out
}

/** What a rule says, the key of who asked about it and of its state: a changed limit is another rule. */
export const ruleKey = (r: Pick<AlertRule, 'op' | 'value'>) => `${r.op}:${r.value}`

function checkAlerts(raw: unknown): AlertRule[] {
  if (!Array.isArray(raw)) return []
  const out: AlertRule[] = []
  for (const a of raw.slice(0, MAX_ALERTS)) {
    if (!isObj(a)) continue
    const op = pick(a.op, ['lt', 'gt'] as const)
    const tone = pick(a.tone, ALERT_TONES)
    const value = amount(a.value)
    if (op && tone && value !== undefined) out.push({ op, value, tone, ...(a.notify === true && { notify: true as const }) })
  }
  return out
}

function checkNumbers(raw: unknown): NumberLook | undefined {
  if (!isObj(raw)) return undefined
  const out: NumberLook = {}
  if (raw.short === true) out.short = true
  const d = int(raw.decimals, 0, 2)
  if (d !== undefined) out.decimals = d as NumberLook['decimals']
  return Object.keys(out).length ? out : undefined
}

function checkShow(raw: unknown): ShowParts | undefined {
  if (!isObj(raw)) return undefined
  const out: ShowParts = {}
  for (const k of ['delta', 'sub', 'icon'] as const) if (raw[k] === false) out[k] = false
  if (raw.spark === true) out.spark = true
  return Object.keys(out).length ? out : undefined
}

export function checkWidget(raw: unknown): WidgetConfig | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null
  const type = pick(raw.type, WIDGET_TYPES)
  if (!type) return null
  const w: WidgetConfig = {
    id: raw.id,
    type,
    w: pick(raw.w, ['t1', 't2'] as const) ?? ((int(raw.w, 1, 4) ?? 1) as WidgetConfig['w']),
    h: (int(raw.h, 1, 3) ?? 1) as WidgetConfig['h'],
  }
  const builtin = typeof raw.builtin === 'string' && BUILTIN_RE.test(raw.builtin) ? raw.builtin : undefined
  if (builtin) w.builtin = builtin
  const title = str(raw.title, 80)
  if (title) w.title = title
  const sub = str(raw.sub, 120)
  if (sub) w.sub = sub
  const c = color(raw.color)
  if (c) w.color = c
  const series = checkSeries(raw.series)
  if (series.length) w.series = series
  // A catalog widget needs at least one measure; a builtin needs none.
  if (!builtin && !series.length) return null
  if (typeof raw.dim === 'string' && DIM_RE.test(raw.dim)) w.dim = raw.dim
  const grain = pick(raw.grain, GRAINS as readonly Grain[])
  if (grain) w.grain = grain
  const range = checkRange(raw.range)
  if (range) w.range = range
  const compare = pick(raw.compare, COMPARES)
  if (compare) w.compare = compare
  const filters = checkFilters(raw.filters)
  if (filters.length) w.filters = filters
  const target = amount(raw.target)
  if (target !== undefined) w.target = target
  const limit = int(raw.limit, 1, MAX_LIMIT)
  if (limit) w.limit = limit
  if (raw.split === true) w.split = true
  const extras = checkSeries(raw.extras).slice(0, MAX_EXTRAS)
  if (extras.length) w.extras = extras
  const alerts = checkAlerts(raw.alerts)
  if (alerts.length) w.alerts = alerts
  const num = checkNumbers(raw.num)
  if (num) w.num = num
  const size = pick(raw.size, ['s', 'l'] as const)
  if (size) w.size = size
  const show = checkShow(raw.show)
  if (show) w.show = show
  const deltaAs = pick(raw.deltaAs, ['abs', 'value'] as const)
  if (deltaAs) w.deltaAs = deltaAs
  if (raw.tint === true) w.tint = true
  const icon = pick(raw.icon, CARD_ICONS)
  if (icon) w.icon = icon
  const note = str(raw.note, 240)
  if (note) w.note = note
  if (isCardLink(raw.link)) w.link = raw.link
  const stack = pick(raw.stack, ['stack', 'group'] as const)
  if (stack) w.stack = stack
  const calc = pick(raw.calc, CALCS)
  if (calc) w.calc = calc
  if (raw.others === true) w.others = true
  const derive = pick(raw.derive, DERIVES)
  if (derive) w.derive = derive
  if (raw.labels === true) w.labels = true
  if (raw.legend === false) w.legend = false
  return w
}

/** A saved layout, or null when nothing usable is left. Duplicate ids keep the first. */
export function checkLayout(raw: unknown): AreaLayout | null {
  if (!isObj(raw) || !Array.isArray(raw.widgets)) return null
  const seen = new Set<string>()
  const widgets: WidgetConfig[] = []
  for (const r of raw.widgets.slice(0, MAX_WIDGETS)) {
    const w = checkWidget(r)
    if (!w || seen.has(w.id)) continue
    seen.add(w.id)
    widgets.push(w)
  }
  const known = Array.isArray(raw.seen) ? [...new Set(raw.seen.filter((x): x is string => typeof x === 'string' && BUILTIN_RE.test(x)))].slice(0, 80) : []
  const out: AreaLayout = known.length ? { v: 1, widgets, seen: known } : { v: 1, widgets }
  if (isCardLink(raw.page)) out.page = raw.page
  return out
}

export const DEFAULT_SETTINGS: DashboardSettings = { range: { kind: 'preset', preset: '30d' }, compare: 'previous', filters: [] }

export function checkSettings(raw: unknown): DashboardSettings {
  if (!isObj(raw)) return DEFAULT_SETTINGS
  const range = checkRange(raw.range)
  return {
    range: range && range.kind !== 'page' ? range : DEFAULT_SETTINGS.range,
    compare: pick(raw.compare, COMPARES) ?? DEFAULT_SETTINGS.compare,
    filters: checkFilters(raw.filters),
  }
}

/** Area keys name a page part: 'orders.overview.kpis'. */
export const AREA_KEY_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+){1,4}$/
export const isAreaKey = (v: unknown): v is string => typeof v === 'string' && v.length <= 96 && AREA_KEY_RE.test(v)

/** The area key of a shared overview shell, from its data route: '/api/admin/labels/overview' → 'labels.overview.kpis'. */
export function areaFromEndpoint(endpoint: string, part = 'kpis'): string {
  const segs = endpoint.split('?')[0].replace(/^\/api\/admin\//, '').split('/').filter(Boolean).map((s) => s.toLowerCase().replace(/[^a-z0-9_]/g, '_')).slice(-3)
  if (!segs.length || !/^[a-z]/.test(segs[0])) segs.unshift('page')
  return [...segs, part].join('.')
}

let n = 0
/** A widget id unique enough within one layout. */
export const newWidgetId = () => `w${Date.now().toString(36)}${(n++).toString(36)}`
