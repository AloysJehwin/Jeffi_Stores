'use client'

import { useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Kpi } from '@/components/admin/kit/core'
import type { WidgetConfig } from '@/lib/dashboards/types'
import { NotFollowed, useNotFollowed } from './CardParts'
import { GaugeView, HeatView, MapView, MultiView } from './MoreViews'
import { useWidgetResult, type WidgetContext } from './query'
import { shape } from './shape'
import { useCatalog, useWidgetText } from './stores'
import { CardCurrency, useSeriesName } from './value-text'
import { DimView, FunnelView, NumberView, ProgressView, TableView, TileView, TimeView, WidgetCard } from './WidgetViews'

// A widget built from the catalog: runs its query and draws the result.

const BOX = { 1: 'h-40', 2: 'h-60', 3: 'h-[21rem]' } as const

export function CatalogWidget({ cfg, ctx }: { cfg: WidgetConfig; ctx: WidgetContext }) {
  const text = useWidgetText()
  const { catalog } = useCatalog()
  const { query: q, result: raw, error } = useWidgetResult(cfg, ctx)
  const r = useShaped(cfg, raw)
  const skipped = useNotFollowed(cfg, ctx)
  const measureName = cfg.series?.[0] ? text.measure(cfg.series[0].measure) : ''
  const cube = catalog?.measures.find((m) => m.id === cfg.series?.[0]?.measure)?.cube
  const dimMeta = cfg.dim ? catalog?.cubes.find((c) => c.id === cube)?.dims.find((d) => d.id === cfg.dim) : undefined
  const dimName = dimMeta ? text.dim(dimMeta.label) : (cfg.dim ?? '')
  const title = cfg.title ?? (cfg.series?.[0]?.label || (q?.dim && !q.split ? text.t('byDim', { measure: measureName, dim: dimName }) : measureName))

  const money = (node: ReactNode) => <CardCurrency.Provider value={r?.currency}>{node}</CardCurrency.Provider>
  if (cfg.type === 'tile') {
    if (!r || !r.series.length) return <Kpi label={title} value={error || r ? '-' : '…'} sub={error ?? cfg.sub} />
    return money(<TileView cfg={cfg.title ? cfg : { ...cfg, title }} result={r} compare={q?.compare} foot={skipped && <NotFollowed text={skipped} />} />)
  }

  let body
  if (!q) body = <p className="text-xs text-foreground-muted">{text.t('pickMetric')}</p>
  else if (error) body = <p className="text-xs text-red-600 dark:text-red-400 py-6 text-center">{error}</p>
  else if (!r) body = <div className={`${cfg.type === 'number' ? 'h-16' : BOX[cfg.h]} rounded-lg bg-surface-secondary animate-pulse`} />
  // A split by a field that found no records has no values at all.
  else if (!r.series.length) body = <p className="py-8 text-center text-xs text-foreground-muted">{text.t('noData')}</p>
  else {
    switch (cfg.type) {
      case 'number':
        body = <NumberView cfg={cfg} result={r} />
        break
      case 'progress':
        body = <ProgressView cfg={cfg} result={r} />
        break
      case 'gauge':
        body = <GaugeView cfg={cfg} result={r} />
        break
      case 'heat':
        body = <HeatView cfg={cfg} result={r} adds={!!catalog?.measures.find((m) => m.id === cfg.series?.[0]?.measure)?.adds} />
        break
      case 'map':
        body = <MapView cfg={cfg} result={r} dimLabel={dimMeta?.label} />
        break
      case 'multi':
        body = <MultiView cfg={cfg} result={r} />
        break
      case 'funnel':
        body = <FunnelView cfg={cfg} result={r} />
        break
      case 'table':
        body = <TableView cfg={cfg} result={r} dimLabel={dimMeta?.label} dimName={r.kind === 'time' ? text.t('period') : dimName} />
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
  return money(
    <WidgetCard title={title} hint={cfg.sub}>
      {body}
      <NotFollowed text={skipped} />
    </WidgetCard>
  )
}

/** The answer as the card's settings shape it (worked out, the rest, running totals…). */
export function useShaped(cfg: WidgetConfig, r: ReturnType<typeof useWidgetResult>['result']) {
  // i18n-keys: admin.adjust.cardKit.derived.*
  const k = useTranslations('admin.adjust.cardKit')
  const name = useSeriesName()
  const { catalog } = useCatalog()
  return useMemo(() => {
    if (!r || !(cfg.derive || cfg.others || cfg.calc)) return r
    const adds = (m: string) => !!catalog?.measures.find((x) => x.id === m)?.adds
    return shape(cfg, r, { adds, others: k('others'), derived: (d, a, b) => k(`derived.${d}`, { a: name(a), b: name(b) }) })
    // name and k read the same words for the same series
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, r, catalog])
}
