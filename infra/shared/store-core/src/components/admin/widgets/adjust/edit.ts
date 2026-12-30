import type { NumberDef } from '@/lib/dashboards/defs'
import { newWidgetId } from '@/lib/dashboards/layout'
import { derivedFormat, shows } from '@/lib/dashboards/shape'
import {
  MAX_SERIES,
  MAX_TILE_SERIES,
  isDimChart,
  isTimeChart,
  type CardWidth,
  type CatalogDimMeta,
  type CatalogMeta,
  type FilterSpec,
  type Format,
  type SeriesSpec,
  type WidgetConfig,
  type WidgetType,
} from '@/lib/dashboards/types'

// What the settings pop-up does to a card's settings. No screen code here.

/** A card the page itself puts there. */
export interface BuiltinInfo {
  id: string
  label: string
  /** A KPI card: its label and sub line can be renamed, its value coloured. */
  kpi: boolean
  /** Has a title that can be renamed. */
  titled: boolean
  w: CardWidth
}

const MULTI = new Set<WidgetType>(['line', 'area', 'bar', 'combo', 'multi', 'number', 'table', 'funnel'])
/** How many values a card of this type can hold. */
export const maxSeries = (type: WidgetType) => (type === 'tile' ? MAX_TILE_SERIES : MULTI.has(type) ? MAX_SERIES : 1)

/** The page's card as the page has it. */
export const pageCard = (b: Pick<BuiltinInfo, 'id' | 'kpi' | 'w'>): WidgetConfig => ({ id: b.id, builtin: b.id, type: b.kpi ? 'tile' : 'number', w: b.w, h: 2 })

/** A new card for a value: a KPI card in a KPI row and for a value that has no history, else a line over time. */
export const newCard = (measure: string, tile: boolean): WidgetConfig => ({ id: newWidgetId(), type: tile ? 'tile' : 'line', w: tile ? 1 : 2, h: tile ? 1 : 2, series: [{ measure }] })

/** The values a card asks the catalog for. */
export const seriesOf = (cfg: WidgetConfig): SeriesSpec[] => (cfg.builtin ? cfg.extras : cfg.series) ?? []
export const withSeries = (cfg: WidgetConfig, series: SeriesSpec[]): WidgetConfig => (cfg.builtin ? { ...cfg, extras: series.length ? series : undefined } : { ...cfg, series })

/** The page's card built from values of the catalog instead; how it looks stays. */
export function toOwn({ builtin: _, extras = [], ...cfg }: WidgetConfig, measure: string, tile: boolean): WidgetConfig {
  return { ...cfg, type: tile ? 'tile' : 'line', h: tile ? 1 : 2, series: [{ measure }, ...extras] }
}

/** The page's card drawn from its definition: the same number, with every option of the catalog; how it looks stays. */
export function fromDef({ builtin: _, extras = [], ...cfg }: WidgetConfig, def: NumberDef, tile: boolean): WidgetConfig {
  const series: SeriesSpec[] = [{ measure: def.m, ...(def.f?.length && { filters: def.f }) }, ...extras]
  return { ...cfg, type: tile ? 'tile' : 'line', h: tile ? 1 : 2, series, ...(def.list && !cfg.link && { link: def.list }) }
}

/** Back to the page's own value; how it looks stays. */
export function toPage(cfg: WidgetConfig, b: BuiltinInfo): WidgetConfig {
  const { title, sub, color, size, show, tint, icon, note, link } = cfg
  return { ...pageCard(b), w: cfg.w, title, sub, color, size, show, tint, icon, note, link }
}

/** The card drawn another way. `all`: every value it had before a type with room for fewer. */
export function withType(cfg: WidgetConfig, type: WidgetType, dims: CatalogDimMeta[], all: SeriesSpec[] = cfg.series ?? []): WidgetConfig {
  const next: WidgetConfig = { ...cfg, type, series: all.slice(0, maxSeries(type)) }
  // A map groups by a place.
  if (type === 'map') next.dim = (dims.find((d) => d.id === cfg.dim && d.geo) ?? dims.find((d) => d.geo))?.id
  else if (isDimChart(type)) next.dim ??= dims[0]?.id
  if (!isTimeChart(type)) delete next.split
  if (type === cfg.type) return next
  // A chart needs more room than a KPI card, and gives it back.
  if (cfg.type === 'tile') Object.assign(next, { h: Math.max(2, cfg.h), w: cfg.w === 1 ? 2 : cfg.w })
  else if (type === 'tile') Object.assign(next, { h: 1, w: cfg.w === 2 ? 1 : cfg.w })
  return next
}

/** Someone's newer version of the cards with this person's changes on top, by card: what they changed, added or took
 * out since `first` is theirs, the rest as the newer version has it. */
export function onTop(newer: WidgetConfig[], first: WidgetConfig[], draft: WidgetConfig[]): WidgetConfig[] {
  const was = new Map(first.map((w) => [w.id, JSON.stringify(w)]))
  const mine = new Map(draft.map((w) => [w.id, w]))
  const out = newer
    .filter((w) => mine.has(w.id) || !was.has(w.id))
    .map((w) => {
      const d = mine.get(w.id)
      return d && was.get(w.id) !== JSON.stringify(d) ? d : w
    })
  for (const w of draft) if (!was.has(w.id) && !out.some((x) => x.id === w.id)) out.push(w)
  return out
}

/** The unit of the number held against a card's goal and limits: a value worked out from two has its own. */
export function goalFormat(cfg: WidgetConfig, catalog: CatalogMeta | null | undefined): Format {
  const unit = (i: number) => catalog?.measures.find((m) => m.id === cfg.series?.[i]?.measure)?.format ?? 'number'
  return cfg.derive && shows(cfg, () => false).derive ? derivedFormat(cfg.derive, unit(0), unit(1)) : unit(0)
}

/** Fields every value's data has, so filters and grouping work across all of them. */
export function sharedDims(catalog: CatalogMeta, series: SeriesSpec[]): CatalogDimMeta[] {
  const cubes = [...new Set(series.map((s) => catalog.measures.find((m) => m.id === s.measure)?.cube).filter(Boolean))]
  if (!cubes.length) return []
  const lists = cubes.map((c) => catalog.cubes.find((x) => x.id === c)?.dims ?? [])
  return lists[0].filter((d) => lists.every((l) => l.some((x) => x.id === d.id)))
}

const filled = (list: FilterSpec[] | undefined) => {
  const out = list?.filter((f) => f.values.some((v) => v !== ''))
  return out?.length ? out : undefined
}
const filledIn = (list: SeriesSpec[] | undefined) => list?.map((s) => (s.filters ? { ...s, filters: filled(s.filters) } : s))

/** The card without filter rows that are still being typed. */
export const tidy = (w: WidgetConfig): WidgetConfig => ({ ...w, filters: filled(w.filters), series: filledIn(w.series), extras: filledIn(w.extras) })

const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2)
// "refunds" is about "refund".
const alike = (a: string, b: string) => a === b || (a.length > 4 && b.length > 4 && a.slice(0, 5) === b.slice(0, 5))

/** Values whose names share words with a page card's, the closest first. */
export function similarTo(label: string, measures: { id: string; name: string }[], max = 5): string[] {
  const own = words(label)
  if (!own.length) return []
  return measures
    .map(({ id, name }) => {
      const theirs = words(name)
      return { id, score: theirs.filter((w) => own.some((o) => alike(o, w))).length / Math.sqrt(own.length * (theirs.length || 1)) }
    })
    .filter((x) => x.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((x) => x.id)
}

/** Which groups of values a page is about, by the first word of its area key; others go by their own name. */
const ABOUT: Record<string, string[]> = {
  dashboard: ['orders', 'revenue'],
  financial: ['payments', 'revenue', 'refunds', 'expenses', 'settlements'],
  wallet: ['messages', 'ai'],
  cash_sale: ['revenue'],
  customers: ['customers', 'buyers'],
  crm: ['customers', 'buyers'],
  business: ['quotes', 'orders'],
  quotations: ['quotes'],
  customer_programs: ['programs'],
  inventory: ['stock'],
  shelving: ['stock'],
  warehouses: ['stock'],
  brands: ['products'],
  categories: ['products'],
  merchant: ['products', 'ads'],
  purchase_orders: ['purchasing'],
  suppliers: ['purchasing'],
  delhivery: ['fulfilment'],
  labels: ['fulfilment'],
  packing: ['fulfilment'],
  replacements: ['returns'],
  amazon: ['marketplaces'],
  channels: ['marketplaces'],
  amazon_ads: ['ads'],
  google_ads: ['ads'],
  meta_ads: ['ads'],
  marketing: ['ads', 'coupons', 'messages'],
  campaigns: ['messages'],
  review_forms: ['reviews'],
  agent: ['ai'],
}

/** The catalog's groups with those the page is about in front. */
export function groupsFor(area: string, groups: string[]): string[] {
  const own = area.split('.')[0]
  const first = (ABOUT[own] ?? [own]).filter((g) => groups.includes(g))
  return [...first, ...groups.filter((g) => !first.includes(g))]
}
