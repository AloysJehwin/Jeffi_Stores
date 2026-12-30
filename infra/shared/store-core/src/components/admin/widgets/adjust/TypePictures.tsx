'use client'

import { useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { SERIES_COLORS, colorOf } from '@/lib/dashboards/format'
import { WIDGET_TYPES, isDimChart, type CatalogDimMeta, type WidgetConfig, type WidgetType } from '@/lib/dashboards/types'
import { useWidgetResult, type WidgetContext } from '../query'
import { useCatalog, useWidgetText } from '../stores'
import { useValueText } from '../value-text'

// The ways to draw a card, each as a small picture made of the card's own numbers (a sample shape until they are here).

const W = 72
const H = 40
const SAMPLE_LINE = [3, 5, 4, 7, 6, 9, 8]
const SAMPLE_PARTS = [9, 6, 4, 2]
/** Kinds added with the second card kit; their names are in admin.adjust. */
const NEWER = new Set<WidgetType>(['combo', 'multi', 'gauge', 'heat', 'map'])

export function TypePictures({ cfg, ctx, dims, onPick }: { cfg: WidgetConfig; ctx: WidgetContext; dims: CatalogDimMeta[]; onPick: (type: WidgetType) => void }) {
  // i18n-keys: admin.adjust.cardKit.types.*
  const { t } = useWidgetText()
  const k = useTranslations('admin.adjust.cardKit')
  const valueText = useValueText()
  // The map knows India's states; abroad the same answer reads as ranked bars.
  const types = useStoreIsIndia() ? WIDGET_TYPES : WIDGET_TYPES.filter((type) => type !== 'map')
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
  const { catalog } = useCatalog()
  // The heat map is the hours of a week: a value kept by the day has none.
  const daily = !!catalog?.measures.find((m) => m.id === cfg.series?.[0]?.measure)?.daily
  return (
    <div role="group" aria-label={t('form.type')} className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {types.map((type) => {
        const on = cfg.type === type
        return (
          <button
            key={type}
            type="button"
            aria-pressed={on}
            // Slices and bars by group need a field to group by, a map a place.
            disabled={(isDimChart(type) && !dim) || (type === 'map' && !dims.some((d) => d.geo)) || (type === 'heat' && daily)}
            onClick={() => onPick(type)}
            className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border p-2 text-xs disabled:opacity-40 ${on ? 'border-accent-500 bg-accent-500/5 font-medium text-foreground' : 'border-border-default bg-surface text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            <Picture type={type} {...{ line, list, total, color, goal }} />
            <span className="line-clamp-2 min-h-8 text-center leading-4">{NEWER.has(type) ? k(`types.${type}`) : t(`types.${type}`)}</span>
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
  if (type === 'bar' || type === 'combo') {
    const bars = line.length > 14 ? line.slice(-14) : line
    const step = W / bars.length
    const trend = bars.map((v, i) => `${(i * step + step / 2).toFixed(1)} ${(H - 4 - (0.35 + v * 0.5) * (H - 10)).toFixed(1)}`)
    return draw(
      <>
        {bars.map((v, i) => <rect key={i} x={i * step + step * 0.15} y={H - 2 - Math.max(1, v * (H - 6))} width={step * 0.7} height={Math.max(1, v * (H - 6))} rx="1" fill={color} opacity={type === 'combo' ? 0.55 : 1} />)}
        {type === 'combo' && <path d={`M${trend.join(' L')}`} fill="none" stroke={SERIES_COLORS[1]} strokeWidth="2" strokeLinejoin="round" />}
      </>
    )
  }
  if (type === 'multi') {
    const half = (from: number) => line.map((v, i) => `${(from + (i / (line.length - 1)) * 30).toFixed(1)} ${(H / 2 - 2 - v * 12).toFixed(1)}`)
    return draw([0, 36].flatMap((x) => [0, 1].map((row) => <path key={`${x}${row}`} d={`M${half(x).join(' L')}`} transform={`translate(0 ${row * 18})`} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" />)))
  }
  if (type === 'gauge') {
    return draw(
      <>
        <path d="M14 36 A22 22 0 0 1 58 36" fill="none" className="stroke-surface-secondary" strokeWidth="7" strokeLinecap="round" pathLength={100} />
        <path d="M14 36 A22 22 0 0 1 58 36" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.round(goal * 100)} 100`} />
      </>
    )
  }
  if (type === 'heat') {
    return draw(Array.from({ length: 28 }, (_, i) => <rect key={i} x={(i % 7) * 10.3} y={Math.floor(i / 7) * 10} width="9" height="8.5" rx="1.5" fill={color} opacity={0.15 + ((i * 7) % 10) / 12} />))
  }
  if (type === 'map') {
    const cells = [[0, 2], [0, 3], [1, 1], [1, 2], [1, 3], [1, 4], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 1], [3, 2], [3, 3]]
    return draw(cells.map(([r, c], i) => <rect key={i} x={12 + c * 8.5} y={r * 10} width="7.5" height="8.5" rx="1.5" fill={color} opacity={0.2 + ((i * 5) % 9) / 11} />))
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
