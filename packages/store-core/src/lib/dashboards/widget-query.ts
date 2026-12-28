import { resolveRange } from './ranges'
import { isDimChart, isTimeChart, type Compare, type FilterSpec, type WidgetConfig, type WidgetQuery } from './types'
import type { Period } from '../overview/period'

// The question a card asks the catalog, the same in the browser and on the server (card limits).

export interface WidgetContext {
  /** The page's period (or the dashboard's range) that widgets following the page use. */
  period?: Period | null
  compare?: Compare
  /** The page's filters in use, as the catalog's fields: a card follows those its data has. */
  filters?: FilterSpec[]
  /** The page's filters in use that no card can follow, by their names on the page. */
  unfiltered?: string[]
  /** The store's day and financial year for presets (India's when not given). */
  today?: string
  fyStartMonth?: number
}

const TOTAL_TYPES = new Set(['tile', 'number', 'progress', 'funnel', 'gauge'])

export function buildQuery(cfg: WidgetConfig, ctx: WidgetContext): WidgetQuery | null {
  if (!cfg.series?.length) return null
  const p = resolveRange(cfg.range, ctx.period, ctx.today, ctx.fyStartMonth)
  const time = isTimeChart(cfg.type) || (cfg.type === 'table' && !cfg.dim && !!cfg.grain)
  const byDim = isDimChart(cfg.type) || (cfg.type === 'table' && !!cfg.dim) || (time && !!cfg.split && !!cfg.dim)
  const compare = cfg.compare ?? ctx.compare ?? (cfg.type === 'tile' ? 'previous' : 'none')
  const filters = [...(ctx.filters ?? []), ...(cfg.filters ?? [])]
  const q: WidgetQuery = { series: cfg.series, from: p.from, to: p.to, compare: cfg.split ? 'none' : compare }
  if (!TOTAL_TYPES.has(cfg.type)) {
    if (time) q.grain = cfg.grain ?? 'auto'
    if (byDim && cfg.dim) q.dim = cfg.dim
    if (time && cfg.split && cfg.dim) q.split = true
    // A map draws every state, so it asks for all of them: one left out would read 0.
    if (q.dim && !time) q.limit = cfg.type === 'map' ? 40 : (cfg.limit ?? 10)
    // The heat map's cells are the hours of a week.
    if (cfg.type === 'heat') Object.assign(q, { grain: 'weekday_hour', compare: 'none' })
  } else if (cfg.show?.spark) {
    // The totals come along with the steps of the small line.
    q.grain = cfg.grain ?? 'auto'
  }
  if (filters.length) q.filters = filters
  return q
}
