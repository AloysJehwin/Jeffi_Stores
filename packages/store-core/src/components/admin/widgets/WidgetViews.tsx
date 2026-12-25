'use client'

import type { ReactNode } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { currencySymbol } from '@jeffi/i18n'
import { Kpi } from '@/components/admin/kit/core'
import { DonutSplit, RankedBars, TrendChart, type ChartPoint, type SeriesDef } from '@/components/admin/kit/charts'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { chartValue, colorOf, formatValue, seriesDelta } from '@/lib/dashboards/format'
import type { Format, ResultSeries, WidgetConfig, WidgetResult } from '@/lib/dashboards/types'
import { useWidgetText } from './stores'

// How each widget type draws a query result. Tiles are the kit's Kpi card; the rest sit in a WidgetCard.

const HEIGHT = { 1: 160, 2: 240, 3: 340 } as const

/** Widget values in the store's currency, Jeffi's charges in rupees. */
function useValueText() {
  const currency = useStoreConfig().region?.currency
  return (v: number | null | undefined, format: Format) => formatValue(v, format, currency)
}
const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7']

export function WidgetCard({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="h-full min-w-0 bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="min-w-0 break-words text-sm font-semibold text-foreground">{title}</h3>
        <span className="flex items-center gap-2">
          {hint && <span className="text-xs text-foreground-muted">{hint}</span>}
          {action}
        </span>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Delta({ s }: { s: ResultSeries }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const d = seriesDelta(s)
  if (d == null) return null
  const good = s.better === 'down' ? d < 0 : d > 0
  return (
    <span className={`inline-flex items-center gap-1 text-xs ${good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`} title={t('vsCompare', { value: valueText(s.compareTotal, s.format) })}>
      {d >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {(d * 100).toFixed(1)}%
    </span>
  )
}

export function useSeriesName() {
  const text = useWidgetText()
  return (s: ResultSeries) => s.label || text.measure(s.measure)
}

export function TileView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const s = result.series[0]
  return <Kpi label={cfg.title ?? name(s)} value={valueText(s.total, s.format)} delta={seriesDelta(s)} invert={s.better === 'down'} sub={cfg.sub} />
}

export function NumberView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  return (
    <div className="space-y-3">
      {result.series.map((s) => (
        <div key={s.key} className="min-w-0">
          {result.series.length > 1 && <p className="text-xs text-foreground-muted truncate">{name(s)}</p>}
          <p className="text-3xl font-bold tabular-nums text-foreground [overflow-wrap:anywhere]" style={cfg.color ? { color: colorOf(cfg.color, 0) } : undefined}>
            {valueText(s.total, s.format)}
          </p>
          <Delta s={s} />
        </div>
      ))}
    </div>
  )
}

export function ProgressView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const s = result.series[0]
  const target = cfg.target ?? 0
  const share = target > 0 && s.total != null ? s.total / target : null
  return (
    <div>
      <p className="text-2xl font-bold tabular-nums text-foreground">{valueText(s.total, s.format)}</p>
      <div className="mt-3 h-2.5 rounded-full bg-surface-secondary overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, (share ?? 0) * 100))}%`, background: colorOf(cfg.color, 0) }} />
      </div>
      <p className="mt-1.5 text-xs text-foreground-muted">
        {target > 0 ? t('ofTarget', { pct: Math.round((share ?? 0) * 100), target: valueText(target, s.format) }) : t('noTarget')}
      </p>
    </div>
  )
}

/** Each series as a step; the first is 100%. */
export function FunnelView({ result }: { result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const first = result.series[0]?.total ?? 0
  return (
    <div className="space-y-2.5">
      {result.series.map((s, i) => {
        const share = first > 0 && s.total != null ? s.total / first : 0
        const prev = i > 0 ? result.series[i - 1].total : null
        const step = prev && s.total != null ? s.total / prev : null
        return (
          <div key={s.key}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-foreground-secondary">{name(s)}</span>
              <span className="shrink-0 tabular-nums font-semibold text-foreground">
                {valueText(s.total, s.format)}
                {step != null && <span className="ms-1.5 font-normal text-foreground-muted">{(step * 100).toFixed(0)}%</span>}
              </span>
            </div>
            <div className="mt-1 h-3 rounded bg-surface-secondary overflow-hidden">
              <div className="h-full rounded" style={{ width: `${Math.max(2, share * 100)}%`, background: colorOf(undefined, i) }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function useKeyName(result: WidgetResult, dimLabel: string | undefined) {
  const text = useWidgetText()
  return (k: string) => result.names?.[k] ?? (dimLabel ? text.value(dimLabel, k) : k)
}

export function DimView({ cfg, result, dimLabel }: { cfg: WidgetConfig; result: WidgetResult; dimLabel?: string }) {
  const keyName = useKeyName(result, dimLabel)
  const valueText = useValueText()
  const s = result.series[0]
  const { t } = useWidgetText()
  if (!result.labels.length) return <p className="text-xs text-foreground-muted py-8 text-center">{t('noData')}</p>
  if (cfg.type === 'pie' || cfg.type === 'donut') {
    const segments = result.labels.map((k, i) => ({ label: keyName(k), value: Math.max(0, s.values[i] ?? 0), color: colorOf(undefined, i) }))
    return <DonutSplit pie={cfg.type === 'pie'} segments={segments} centerValue={cfg.type === 'donut' ? valueText(s.total, s.format) : undefined} />
  }
  return <RankedBars items={result.labels.map((k, i) => ({ name: keyName(k), value: Math.max(0, s.values[i] ?? 0), sub: valueText(s.values[i], s.format) }))} />
}

export function TableView({ result, dimLabel, dimName }: { result: WidgetResult; dimLabel?: string; dimName: string }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const keyName = useKeyName(result, dimLabel)
  const { t } = useWidgetText()
  const rows = result.kind === 'total' ? [''] : result.labels
  if (result.kind !== 'total' && !rows.length) return <p className="text-xs text-foreground-muted py-8 text-center">{t('noData')}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-start text-xs text-foreground-muted border-b border-border-default">
            {result.kind !== 'total' && <th className="py-2 pe-3 font-medium">{dimName}</th>}
            {result.series.map((s) => (
              <th key={s.key} className="py-2 ps-3 font-medium text-end whitespace-nowrap">
                {name(s)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((k, i) => (
            <tr key={k || i} className="border-b border-border-default last:border-0">
              {result.kind !== 'total' && <td className="py-2 pe-3 text-foreground-secondary max-w-[16rem] truncate">{result.kind === 'time' ? k : keyName(k)}</td>}
              {result.series.map((s) => (
                <td key={s.key} className="py-2 ps-3 text-end tabular-nums text-foreground">
                  {valueText(result.kind === 'total' ? s.total : s.values[i], s.format)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TimeView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const { t } = useWidgetText()
  const india = useStoreIsIndia()
  const height = HEIGHT[cfg.h]
  // Weekday and hour-of-day buckets are categories, not dates.
  if (result.grain === 'weekday' || result.grain === 'hour_of_day') {
    const s = result.series[0]
    const label = (k: string) => (result.grain === 'weekday' ? t(`weekdays.${WEEKDAYS.indexOf(k) + 1}`) : `${k.padStart(2, '0')}:00`)
    return <RankedBars items={result.labels.map((k, i) => ({ name: label(k), value: Math.max(0, s.values[i] ?? 0), sub: valueText(s.values[i], s.format) }))} />
  }
  const kind = cfg.type === 'bar' ? 'bar' : 'line'
  // The left axis is the store's own money. Abroad Jeffi's rupees go with the counts, their sign in the name.
  const axis = (s: ResultSeries) => (s.format === 'money' || (s.format === 'charge' && india) ? 'money' : 'count')
  const label = (s: ResultSeries) => (s.format === 'charge' && !india ? `${name(s)} (${currencySymbol(PLATFORM_CURRENCY)})` : name(s))
  const defs: SeriesDef[] = result.series.map((s, i) => ({
    key: s.key,
    label: label(s),
    color: colorOf(cfg.series?.[i]?.color ?? (i === 0 ? cfg.color : undefined), i),
    kind: cfg.type === 'area' && i === 0 ? 'area' : kind,
    axis: axis(s),
    on: true,
  }))
  const withCompare = result.series.filter((s) => s.compareValues)
  for (const s of withCompare) {
    defs.push({ key: `${s.key}c`, label: t('previousOf', { name: label(s) }), color: 'rgb(148 163 184)', kind: 'line', axis: axis(s), on: false })
  }
  const points: ChartPoint[] = result.labels.map((label, i) => {
    const p: ChartPoint = { label }
    for (const s of result.series) {
      p[s.key] = chartValue(s.values[i], s.format)
      if (s.compareValues) p[`${s.key}c`] = chartValue(s.compareValues[i], s.format)
    }
    return p
  })
  const bucket = result.grain === 'hour' ? 'hour' : result.grain === 'week' ? 'week' : result.grain === 'day' ? 'day' : 'month'
  return <TrendChart points={points} series={defs} height={height} bucket={bucket} ariaLabel={cfg.title ?? defs[0]?.label} />
}
