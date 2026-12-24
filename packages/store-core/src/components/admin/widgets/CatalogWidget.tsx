'use client'

import { useEffect, useMemo, useState } from 'react'
import { Kpi } from '@/components/admin/kit/core'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { resolveRange } from '@/lib/dashboards/ranges'
import { isDimChart, isTimeChart, type Compare, type FilterSpec, type WidgetConfig, type WidgetQuery, type WidgetResult } from '@/lib/dashboards/types'
import { istToday, type Period } from '@/lib/overview/period'
import { runQuery, useCatalog, useWidgetText } from './stores'
import { DimView, FunnelView, NumberView, ProgressView, TableView, TileView, TimeView, WidgetCard } from './WidgetViews'

// A widget built from the catalog: turns its config into a query, runs it, and draws the result.

export interface WidgetContext {
  /** The page's period (or the dashboard's range) that widgets following the page use. */
  period?: Period | null
  compare?: Compare
  filters?: FilterSpec[]
  /** The store's day and financial year for presets (India's when not given). */
  today?: string
  fyStartMonth?: number
}

const TOTAL_TYPES = new Set(['tile', 'number', 'progress', 'funnel'])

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
    if (q.dim && !time) q.limit = cfg.limit ?? 10
  }
  if (filters.length) q.filters = filters
  return q
}

const BOX = { 1: 'h-40', 2: 'h-60', 3: 'h-[21rem]' } as const

export function CatalogWidget({ cfg, ctx }: { cfg: WidgetConfig; ctx: WidgetContext }) {
  const text = useWidgetText()
  const { catalog } = useCatalog()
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

  const ready = state?.key === key ? state : null
  const measureName = cfg.series?.[0] ? text.measure(cfg.series[0].measure) : ''
  const cube = catalog?.measures.find((m) => m.id === cfg.series?.[0]?.measure)?.cube
  const dimMeta = cfg.dim ? catalog?.cubes.find((c) => c.id === cube)?.dims.find((d) => d.id === cfg.dim) : undefined
  const dimName = dimMeta ? text.dim(dimMeta.label) : (cfg.dim ?? '')
  const title = cfg.title ?? (cfg.series?.[0]?.label || (q?.dim && !q.split ? text.t('byDim', { measure: measureName, dim: dimName }) : measureName))

  if (cfg.type === 'tile') {
    if (!ready?.result) return <Kpi label={title} value={ready?.error ? '-' : '…'} sub={ready?.error ?? cfg.sub} />
    return <TileView cfg={cfg} result={ready.result} />
  }

  let body
  if (!q) body = <p className="text-xs text-foreground-muted">{text.t('pickMetric')}</p>
  else if (ready?.error) body = <p className="text-xs text-red-600 dark:text-red-400 py-6 text-center">{ready.error}</p>
  else if (!ready?.result) body = <div className={`${cfg.type === 'number' ? 'h-16' : BOX[cfg.h]} rounded-lg bg-surface-secondary animate-pulse`} />
  else {
    const r = ready.result
    switch (cfg.type) {
      case 'number':
        body = <NumberView cfg={cfg} result={r} />
        break
      case 'progress':
        body = <ProgressView cfg={cfg} result={r} />
        break
      case 'funnel':
        body = <FunnelView result={r} />
        break
      case 'table':
        body = <TableView result={r} dimLabel={dimMeta?.label} dimName={r.kind === 'time' ? text.t('period') : dimName} />
        break
      case 'hbar':
      case 'pie':
      case 'donut':
        body = <DimView cfg={cfg} result={r} dimLabel={dimMeta?.label} />
        break
      default:
        body = <TimeView cfg={cfg} result={r} />
    }
  }
  return (
    <WidgetCard title={title} hint={cfg.sub}>
      {body}
    </WidgetCard>
  )
}
