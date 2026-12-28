'use client'

import { useEffect, useMemo, useState } from 'react'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { resolveRange } from '@/lib/dashboards/ranges'
import { isDimChart, isTimeChart, type Compare, type FilterSpec, type WidgetConfig, type WidgetQuery, type WidgetResult } from '@/lib/dashboards/types'
import { istToday, type Period } from '@/lib/overview/period'
import { runQuery } from './stores'

export interface WidgetContext {
  /** The page's period (or the dashboard's range) that widgets following the page use. */
  period?: Period | null
  compare?: Compare
  filters?: FilterSpec[]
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
    if (q.dim && !time) q.limit = cfg.limit ?? (cfg.type === 'map' ? 40 : 10)
    // The heat map's cells are the hours of a week.
    if (cfg.type === 'heat') Object.assign(q, { grain: 'weekday_hour', compare: 'none' })
  } else if (cfg.show?.spark) {
    // The totals come along with the steps of the small line.
    q.grain = cfg.grain ?? 'auto'
  }
  if (filters.length) q.filters = filters
  return q
}

/** The answer to a widget's question; nothing while it is on its way. */
export function useWidgetResult(cfg: WidgetConfig, ctx: WidgetContext): { query: WidgetQuery | null; result?: WidgetResult; error?: string } {
  const region = useStoreConfig().region
  const today = istToday(new Date(), region?.timeZone)
  const q = useMemo(() => buildQuery(cfg, { ...ctx, today, fyStartMonth: region?.fyStartMonth }), [cfg, ctx, today, region?.fyStartMonth])
  const key = q ? JSON.stringify(q) : ''
  const [state, setState] = useState<{ key: string; result?: WidgetResult; error?: string } | null>(null)
  useEffect(() => {
    if (!q) return
    let live = true
    runQuery(q).then((r) => live && setState({ key, ...r }))
    return () => {
      live = false
    }
    // key carries every field of q
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state?.key === key ? { query: q, result: state.result, error: state.error } : { query: q }
}
