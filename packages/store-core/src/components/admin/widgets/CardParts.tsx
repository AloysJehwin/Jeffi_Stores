'use client'

import { useId } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { colorOf, seriesDelta } from '@/lib/dashboards/format'
import type { NumberLook, ResultSeries, WidgetConfig } from '@/lib/dashboards/types'
import { alertColor } from './card-look'
import { useWidgetResult, type WidgetContext } from './query'
import { useWidgetText } from './stores'
import { useSeriesName, useValueText } from './value-text'

// What a KPI card may carry under its value: a small line, a goal, further values.

/** The value over the card's dates, as wide as the card. */
export function SmallLine({ values, color, height = 28 }: { values: (number | null)[]; color?: string; height?: number }) {
  const id = useId().replace(/[^A-Za-z0-9]/g, '')
  const pts = values.map((v) => v ?? 0)
  if (pts.length < 2) return null
  const min = Math.min(...pts, 0)
  const span = Math.max(...pts) - min || 1
  const xy = pts.map((v, i) => `${((i / (pts.length - 1)) * 100).toFixed(2)} ${(2 + (height - 4) * (1 - (v - min) / span)).toFixed(2)}`)
  const line = `M${xy.join(' L')}`
  const stroke = color ?? 'rgb(var(--c-accent-500))'
  return (
    <svg aria-hidden data-part="line" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="mt-1.5 block w-full" style={{ height }} dir="ltr">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={stroke} stopOpacity=".22" />
          <stop offset="1" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L100 ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function GoalBar({ s, target, color, num }: { s: ResultSeries; target: number; color?: string; num?: NumberLook }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const share = target > 0 && s.total != null ? s.total / target : 0
  const pct = Math.round(share * 100)
  return (
    <div data-part="goal" className="mt-1.5">
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, pct))}>
        <div className="h-full rounded-full bg-accent-500" style={{ width: `${Math.min(100, Math.max(0, share * 100))}%`, backgroundColor: color }} />
      </div>
      <p className="mt-0.5 text-xs text-foreground-muted">{t('ofTarget', { pct, target: valueText(target, s.format, num) })}</p>
    </div>
  )
}

/** Further values, one line each: name, value, change. */
export function MoreValues({ series, colors, num, delta = true }: { series: ResultSeries[]; colors?: (string | undefined)[]; num?: NumberLook; delta?: boolean }) {
  const name = useSeriesName()
  const valueText = useValueText()
  return (
    <ul data-part="more" className="mt-1.5 space-y-0.5 border-t border-border-default pt-1.5">
      {series.map((s, i) => {
        const d = delta ? seriesDelta(s) : null
        return (
          <li key={s.key} className="flex items-baseline justify-between gap-2 text-xs">
            <span className="min-w-0 truncate text-foreground-muted" title={name(s)}>{name(s)}</span>
            <span className="inline-flex shrink-0 items-center gap-1 font-semibold tabular-nums text-foreground" style={colors?.[i] ? { color: colorOf(colors[i], i) } : undefined}>
              {valueText(s.total, s.format, num)}
              {d != null && <Arrow d={d} better={s.better} />}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Arrow({ d, better }: { d: number; better: 'up' | 'down' }) {
  const good = better === 'down' ? d < 0 : d > 0
  const Icon = d >= 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 font-normal ${good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {(d * 100).toFixed(1)}%
    </span>
  )
}

/** A page's own KPI card: values from the catalog under the page's. */
export function BuiltinExtras({ cfg, ctx }: { cfg: WidgetConfig; ctx: WidgetContext }) {
  const own: WidgetConfig = { id: cfg.id, type: 'tile', w: 1, h: 1, series: cfg.extras, range: cfg.range, compare: cfg.compare, filters: cfg.filters, show: cfg.show, grain: cfg.grain }
  const { result, error } = useWidgetResult(own, ctx)
  if (error) return <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>
  if (!result) return <div className="mt-1.5 h-4 animate-pulse rounded bg-surface-secondary" />
  return (
    <>
      {cfg.show?.spark && <SmallLine values={result.series[0].values} color={cfg.color && colorOf(cfg.color, 0)} />}
      <MoreValues series={result.series} colors={cfg.extras?.map((s) => s.color)} num={cfg.num} delta={cfg.show?.delta !== false} />
    </>
  )
}
