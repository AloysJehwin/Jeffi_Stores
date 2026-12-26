'use client'

import { useMemo, type ReactNode } from 'react'
import { colorOf } from '@/lib/dashboards/format'
import { WIDGET_TYPES, isDimChart, type CatalogDimMeta, type WidgetConfig, type WidgetType } from '@/lib/dashboards/types'
import { useWidgetResult, type WidgetContext } from '../query'
import { useWidgetText } from '../stores'
import { useValueText } from '../value-text'

// The ways to draw a card, each as a small picture made of the card's own numbers (a sample shape until they are here).

const W = 72
const H = 40
const SAMPLE_LINE = [3, 5, 4, 7, 6, 9, 8]
const SAMPLE_PARTS = [9, 6, 4, 2]

export function TypePictures({ cfg, ctx, dims, onPick }: { cfg: WidgetConfig; ctx: WidgetContext; dims: CatalogDimMeta[]; onPick: (type: WidgetType) => void }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const first = useMemo(() => cfg.series?.slice(0, 1), [cfg.series])
  const dim = cfg.dim ?? dims[0]?.id
  const base = { id: cfg.id, w: 1, h: 1, series: first, range: cfg.range, filters: cfg.filters } as const
  const time = useWidgetResult({ ...base, type: 'line' }, ctx).result?.series[0]
  const parts = useWidgetResult({ ...base, type: 'hbar', dim, limit: 5, series: dim ? first : undefined }, ctx).result?.series[0]
  const line = shape(time?.values, SAMPLE_LINE)
  const list = shape(parts?.values, SAMPLE_PARTS).slice(0, 5)
  const total = time && valueText(time.total, time.format, { short: true })
  const color = colorOf(cfg.color ?? cfg.series?.[0]?.color, 0)
  const goal = cfg.target && time?.total ? Math.min(1, Math.max(0, time.total / cfg.target)) : 0.6
  return (
    <div role="group" aria-label={t('form.type')} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {WIDGET_TYPES.map((type) => {
        const on = cfg.type === type
        return (
          <button
            key={type}
            type="button"
            aria-pressed={on}
            // Slices and bars by group need a field to group by.
            disabled={isDimChart(type) && !dim}
            onClick={() => onPick(type)}
            className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border p-2 text-xs disabled:opacity-40 ${on ? 'border-accent-500 bg-accent-500/5 font-medium text-foreground' : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <Picture type={type} {...{ line, list, total, color, goal }} />
            <span className="line-clamp-2 min-h-8 text-center leading-4">{t(`types.${type}`)}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The values as shares of the largest; `sample` when there is nothing to draw. */
function shape(values: (number | null)[] | undefined, sample: number[]): number[] {
  const own = values?.map((v) => Math.max(0, v ?? 0)) ?? []
  const use = own.length > 1 && Math.max(...own) > 0 ? own : sample
  const max = Math.max(...use)
  return use.map((v) => v / max)
}

function Picture({ type, line, list, total, color, goal }: { type: WidgetType; line: number[]; list: number[]; total: string | undefined; color: string; goal: number }) {
  const at = (v: number, i: number) => `${((i / (line.length - 1)) * W).toFixed(1)} ${(H - 3 - v * (H - 8)).toFixed(1)}`
  const path = `M${line.map(at).join(' L')}`
  const soft = `color-mix(in srgb, ${color} 22%, transparent)`
  const draw = (body: ReactNode) => (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="h-10 w-full">
      {body}
    </svg>
  )
  if (type === 'tile' || type === 'number') {
    return (
      <span aria-hidden className={`flex h-10 w-full min-w-0 items-center justify-center font-bold tabular-nums text-foreground ${type === 'number' ? 'text-lg' : 'rounded-md border border-border-default bg-surface-elevated text-xs'}`}>
        <span className="truncate px-1">{total ?? '123'}</span>
      </span>
    )
  }
  if (type === 'line' || type === 'area') {
    return draw(
      <>
        {type === 'area' && <path d={`${path} L${W} ${H} L0 ${H} Z`} fill={soft} />}
        <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </>
    )
  }
  if (type === 'bar') {
    const bars = line.length > 14 ? line.slice(-14) : line
    const step = W / bars.length
    return draw(bars.map((v, i) => <rect key={i} x={i * step + step * 0.15} y={H - 2 - Math.max(1, v * (H - 6))} width={step * 0.7} height={Math.max(1, v * (H - 6))} rx="1" fill={color} />))
  }
  if (type === 'hbar' || type === 'funnel') {
    // A funnel narrows towards its middle, ranked bars start at one edge.
    const rows = type === 'funnel' ? [1, 0.7, 0.45, 0.25] : list.slice(0, 4)
    return draw(rows.map((v, i) => <rect key={i} x={type === 'funnel' ? (W - v * W) / 2 : 0} y={2 + i * 9.5} width={Math.max(2, v * W)} height="7" rx="1.5" fill={colorOf(undefined, i)} />))
  }
  if (type === 'pie' || type === 'donut') {
    const sum = list.reduce((a, b) => a + b, 0)
    const r = type === 'pie' ? 9 : 13
    const round = 2 * Math.PI * r
    let from = 0
    return draw(
      <g transform={`rotate(-90 ${W / 2} ${H / 2})`} fill="none" strokeWidth={type === 'pie' ? 18 : 8}>
        {list.map((v, i) => {
          const share = (v / sum) * round
          const arc = <circle key={i} cx={W / 2} cy={H / 2} r={r} stroke={colorOf(undefined, i)} strokeDasharray={`${share} ${round - share}`} strokeDashoffset={-from} />
          from += share
          return arc
        })}
      </g>
    )
  }
  if (type === 'progress') {
    return draw(
      <>
        <rect y="15" width={W} height="10" rx="5" className="fill-surface-secondary" />
        <rect y="15" width={Math.max(10, goal * W)} height="10" rx="5" fill={color} />
      </>
    )
  }
  return draw(
    [0, 1, 2, 3].map((i) => (
      <g key={i} className={i ? 'fill-foreground-muted' : 'fill-foreground'} opacity={i ? 0.5 : 1}>
        <rect y={3 + i * 10} width={[30, 24, 34, 20][i]} height="3.5" rx="1.5" />
        <rect x={W - [16, 12, 18, 10][i]} y={3 + i * 10} width={[16, 12, 18, 10][i]} height="3.5" rx="1.5" />
      </g>
    ))
  )
}
