'use client'

// Chart cards for every admin page (promoted from financial/_components/OverviewCharts.tsx).
// Trend lines own their empty state, hover tooltip and IST bucket labels.

import { useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, formatDate, numberTagFor } from '@jeffi/i18n'
import { numStr, rs, rsCompact } from './format'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import { CardSlotContext, cardProps, tintOf, useCardSlot } from './card-slot'
import { NoteMark, TitleIcon } from './own-card'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'

export type OutflowSegment = { label: string; value: number; color: string }
export type RankedItem = { name: string; value: number; sub?: string }
export type Granularity = 'day' | 'week' | 'month'
export type TrendPoint = { label: string } & Record<string, number | string>

// timeZone undefined: these dates stay in the viewer's zone, as toLocaleDateString had them.
const localDate = (d: Date, locale: string, options: Intl.DateTimeFormatOptions) => formatDate(d, locale, { ...options, timeZone: undefined })

/** The viewer's language and its "Week of {day}" line; English when absent. */
export interface BucketWords {
  locale?: string
  weekOf?: (day: string) => string
}

const englishWeekOf = (day: string) => `Week of ${day}`

function bucketLabel(iso: string, g: Granularity, full = false, { locale = 'en', weekOf = englishWeekOf }: BucketWords = {}): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`)
  if (isNaN(d.getTime())) return iso
  if (g === 'month') return localDate(d, locale, { month: 'short', year: full ? 'numeric' : '2-digit' })
  const day = localDate(d, locale, { day: 'numeric', month: 'short', year: full ? 'numeric' : undefined })
  return g === 'week' && full ? weekOf(day) : day
}

export function ChartCard({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  const slot = useCardSlot()
  return (
    <div data-anchor="section" data-card="" {...cardProps(slot)} className="min-w-0 bg-surface-elevated rounded-xl border border-border-default p-4 md:p-5" style={tintOf(slot?.look)}>
      <div className="group/anchor flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="text-sm font-semibold text-foreground">
          <TitleIcon look={slot?.look} />
          {title}
          {slot?.look?.note && <NoteMark text={slot.look.note} />}
          <AnchorLink label={title} />
        </h3>
        <span className="flex items-center gap-2">
          {hint && <span className="text-xs text-foreground-muted">{hint}</span>}
          {action}
        </span>
      </div>
      <CardSlotContext.Provider value={null}>{children}</CardSlotContext.Provider>
    </div>
  )
}

// ── What the two line charts share: a scale of round numbers, and dates that thin out where there is little room ──

/** Over the plot's 0..100 height: a little air above and below. */
const plotY = (share: number) => 3 + (1 - share) * 94
const plotX = (i: number, n: number) => 1 + (n <= 1 ? 49 : (i / (n - 1)) * 98)

const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
/** How far apart the grid lines stand so that `lines` of them reach `v`, each on a number that reads round. */
function gridStep(v: number, lines: number, whole: boolean): number {
  const raw = v / lines
  if (!(raw > 0)) return 1
  const pow = 10 ** Math.floor(Math.log10(raw))
  return STEPS.map(s => s * pow).find(s => s >= raw - 1e-9 && (!whole || Number.isInteger(s))) ?? 10 * pow
}

/** The dates written under a chart; the `wide` ones only where it has room for them all. */
function dateTicks(n: number): { i: number; wide: boolean }[] {
  const count = n <= 8 ? n : 7
  const at = n <= 1 ? [0] : [...new Set(Array.from({ length: count }, (_, k) => Math.round((k / (count - 1)) * (n - 1))))]
  return at.map((i, k) => ({ i, wide: at.length > 4 && (at.length - 1 - k) % 2 === 1 }))
}
const WIDE_ONLY = '[@container_(max-width:28rem)]:hidden'

/** The numbers beside a chart, one at each grid line. */
function Scale({ side, marks }: { side: 'start' | 'end'; marks: { at: number; text: string }[] }) {
  return (
    <div className={`absolute top-0 w-9 ${side === 'start' ? 'start-0' : 'end-0'}`} style={{ bottom: 20 }}>
      {marks.map(m => (
        <span key={m.at} className={`absolute -translate-y-1/2 whitespace-nowrap text-[11px] tabular-nums text-foreground-muted ${side === 'start' ? 'end-1' : 'start-1'}`} style={{ top: `${m.at}%` }}>
          {m.text}
        </span>
      ))}
    </div>
  )
}

function Dates({ n, text, style }: { n: number; text: (i: number) => string; style: React.CSSProperties }) {
  const ticks = dateTicks(n)
  return (
    <div className="absolute bottom-0 h-5" style={style}>
      {ticks.map(({ i, wide }, k) => (
        <span
          key={i}
          className={`absolute whitespace-nowrap text-[11px] text-foreground-muted ${wide ? WIDE_ONLY : ''}`}
          style={{ left: `${plotX(i, n)}%`, transform: `translateX(${k === 0 ? '0' : k === ticks.length - 1 ? '-100%' : '-50%'})` }}
        >
          {text(i)}
        </span>
      ))}
    </div>
  )
}

export type Line = { key: string; label: string; color: string; points: number[] }
/** `charge`: money in the platform's currency, for what Jeffi itself charges. */
export type LineUnit = 'money' | 'charge' | 'count' | 'percent'

// Hand-rolled multi-line SVG trend (no chart library); handles negative values.
export function TrendLines({
  months,
  lines,
  ariaLabel,
  granularity,
  unit = 'money',
}: {
  months: string[]
  lines: Line[]
  ariaLabel: string
  granularity: Granularity
  unit?: LineUnit
}) {
  const tk = useTranslations('admin.kit')
  const words: BucketWords = { locale: useLocale(), weekOf: day => tk('charts.weekOf', { day }) }
  const store = useStoreConfig().region?.currency
  const currency = unit === 'charge' ? PLATFORM_CURRENCY : store
  const [hover, setHover] = useState<number | null>(null)
  const active = lines.filter(l => l.points.some(p => p !== 0))
  if (!months.length || !active.length) {
    return <p className="text-xs text-foreground-muted py-8 text-center">{tk('charts.noData')}</p>
  }

  const n = months.length
  const flat = active.flatMap(l => l.points)
  const most = Math.max(0, ...flat)
  const least = Math.min(0, ...flat)
  const step = gridStep(most - least, 3, unit === 'count')
  const low = Math.floor(least / step + 1e-9)
  const rows = Math.max(1, Math.ceil(most / step - 1e-9) - low)
  const x = (i: number) => plotX(i, n)
  const y = (v: number) => plotY((v / step - low) / rows)
  const grid = Array.from({ length: rows + 1 }, (_, k) => (low + k) * step)
  const plot = { left: 40, right: 4 }
  const sign = unit === 'percent' ? '%' : ''
  const read = (v: number) => (unit === 'money' || unit === 'charge' ? rsCompact(v, currency) : numStr(v, currency) + sign)

  return (
    <div dir="ltr" className="w-full [container-type:inline-size]">
      {/* max-w-full: without it the least height becomes a least width through the ratio, 657px on a phone. */}
      <div className="relative min-h-44 max-w-full" style={{ aspectRatio: '560 / 150' }}>
        <Scale side="start" marks={grid.map(v => ({ at: y(v), text: compact(v, currency) + sign }))} />
        <div className="absolute top-0" style={{ ...plot, bottom: 20 }}>
          <svg viewBox="0 0 100 100" className="block h-full w-full" preserveAspectRatio="none" role="img" aria-label={ariaLabel}>
            {grid.map((v, k) => (
              <line key={k} x1={0} x2={100} y1={y(v)} y2={y(v)} className="stroke-border-default" strokeWidth={1} strokeDasharray={low + k === 0 ? undefined : '3 3'} vectorEffect="non-scaling-stroke" />
            ))}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={3} y2={97} className="stroke-border-default" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
            {active.map(l => (
              <g key={l.key} fill="none" stroke={l.color} strokeLinejoin="round" strokeLinecap="round">
                <polyline strokeWidth={2} vectorEffect="non-scaling-stroke" points={l.points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
                {l.points.map((v, i) => (
                  <path key={i} d={`M${x(i)} ${y(v)}h.01`} strokeWidth={hover === i ? 7 : 4} vectorEffect="non-scaling-stroke" />
                ))}
              </g>
            ))}
            {months.map((m, i) => (
              <rect
                key={m}
                x={x(i) - 49 / Math.max(1, n - 1)}
                y={0}
                width={98 / Math.max(1, n - 1)}
                height={100}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              />
            ))}
          </svg>

          {hover !== null && months[hover] && (
            <div
              className="pointer-events-none absolute top-0 z-10 max-w-full rounded-lg bg-surface-elevated px-2.5 py-2 text-xs shadow-lg ring-1 ring-border-default"
              style={{ left: `${x(hover)}%`, transform: `translateX(-${x(hover)}%)` }}
            >
              <div className="mb-1 whitespace-nowrap font-semibold text-foreground">{bucketLabel(months[hover], granularity, true, words)}</div>
              {active.map(l => (
                <div key={l.key} className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: l.color }} />
                  <span className="text-foreground-muted">{l.label}</span>
                  <span className="ms-auto whitespace-nowrap font-semibold tabular-nums text-foreground">{read(l.points[hover])}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <Dates n={n} text={i => bucketLabel(months[i], granularity, false, words)} style={plot} />
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
        {active.map(l => (
          <div key={l.key} className="flex min-w-0 items-center gap-1.5 text-xs text-foreground-secondary [overflow-wrap:anywhere]">
            <span className="inline-block w-2.5 h-2.5 shrink-0 rounded-full" style={{ background: l.color }} />
            {l.label}
          </div>
        ))}
      </div>
    </div>
  )
}

export const GRAN_HINT: Record<Granularity, string> = { day: 'by day', week: 'by week', month: 'by month' }
export const num = (p: TrendPoint, k: string) => Number(p[k]) || 0

export function MixDonutCard({
  title,
  hint,
  segments,
  total,
  totalLabel,
}: {
  title: string
  hint?: string
  segments: OutflowSegment[]
  total: string
  totalLabel: string
}) {
  const tk = useTranslations('admin.kit')
  return (
    <ChartCard title={title} hint={hint}>
      {segments.length ? (
        <DonutSplit segments={segments} centerValue={total} centerLabel={totalLabel} />
      ) : (
        <p className="text-xs text-foreground-muted py-8 text-center">{tk('charts.noData')}</p>
      )}
    </ChartCard>
  )
}

const SERIES_PALETTE = ['rgb(59 130 246)', 'rgb(16 185 129)', 'rgb(234 179 8)', 'rgb(168 85 247)', 'rgb(239 68 68)', 'rgb(236 72 153)']

/** One line per key (e.g. AI cost per provider) over the period. */
export function KeyedTrendCard({
  title,
  hint,
  data,
  keys,
  labels,
  granularity,
  unit,
}: {
  title: string
  hint?: string
  data: TrendPoint[]
  keys: string[]
  labels?: Record<string, string>
  granularity: Granularity
  unit?: LineUnit
}) {
  const tk = useTranslations('admin.kit')
  const lines: Line[] = keys.map((k, i) => ({
    key: k,
    label: labels?.[k] ?? k,
    color: SERIES_PALETTE[i % SERIES_PALETTE.length],
    points: data.map(d => num(d, k)),
  }))
  // i18n-keys: admin.kit.charts.granHint.*
  return (
    <ChartCard title={title} hint={hint ?? tk(`charts.granHint.${granularity}`)}>
      <TrendLines months={data.map(d => d.label)} lines={lines} granularity={granularity} unit={unit} ariaLabel={tk('charts.overPeriod', { title })} />
    </ChartCard>
  )
}

/** Ranked horizontal bars in a card (top suppliers, products, channels). */
export function RankedBarsCard({ title, hint, items, barClass }: { title: string; hint?: string; items: RankedItem[]; barClass?: string }) {
  const tk = useTranslations('admin.kit')
  return (
    <ChartCard title={title} hint={hint}>
      {items.length ? <RankedBars items={items} barClass={barClass} /> : <p className="text-xs text-foreground-muted py-8 text-center">{tk('charts.noData')}</p>}
    </ChartCard>
  )
}

// Dashboard charts (merged from components/admin/dashboard/Charts.tsx and Primitives.tsx).

type OrderTrendPoint = {
  label: string
  revenue: number
  orders: number
  paidOrders: number
  customers: number
  units: number
  aov: number
}

/** Any time series row: a date label plus numeric values keyed by series. */
export type ChartPoint = { label: string } & Record<string, number | string>

type SeriesKey = string
type Axis = 'money' | 'count'
export interface SeriesDef {
  key: SeriesKey
  label: string
  color: string
  kind: 'area' | 'line' | 'bar'
  axis: Axis
  /** Initially shown; defaults to the first two series. */
  on?: boolean
}

const SERIES: SeriesDef[] = [
  { key: 'revenue', label: 'Revenue', color: 'rgb(16 185 129)', kind: 'area', axis: 'money' },
  { key: 'orders', label: 'Orders', color: 'rgb(224 123 63)', kind: 'bar', axis: 'count' },
  { key: 'paidOrders', label: 'Paid Orders', color: 'rgb(59 130 246)', kind: 'line', axis: 'count' },
  { key: 'aov', label: 'AOV', color: 'rgb(168 85 247)', kind: 'line', axis: 'money' },
  { key: 'units', label: 'Units', color: 'rgb(234 179 8)', kind: 'line', axis: 'count' },
  { key: 'customers', label: 'Customers', color: 'rgb(236 72 153)', kind: 'line', axis: 'count' },
]

/** Short number for a scale: 1234 → "1.2k", 1500000 → "15L"; outside India "1.2K", "1.5M". */
function compact(v: number, currency?: string): string {
  if (currency && currency !== DEFAULT_CURRENCY) return new Intl.NumberFormat(numberTagFor(currency, DEFAULT_LOCALE), { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  const a = Math.abs(v)
  const [by, unit] = a >= 1e7 ? [1e7, 'Cr'] : a >= 1e5 ? [1e5, 'L'] : a >= 1e3 ? [1e3, 'k'] : [1, '']
  return `${Number((v / by).toFixed(by === 1 && a < 10 ? 2 : 1))}${unit}`
}

export type TrendBucket = 'hour' | 'day' | 'week' | 'month'

function inferBucket(points: { label: string }[]): TrendBucket {
  const times = points.map(p => new Date(p.label).getTime()).filter(t => !isNaN(t))
  if (times.length < 2) return 'day'
  const gaps = times
    .slice(1)
    .map((t, i) => t - times[i])
    .filter(g => g > 0)
    .sort((a, b) => a - b)
  const g = gaps[Math.floor(gaps.length / 2)] || 0
  if (g <= 2 * 3600_000) return 'hour'
  if (g <= 2 * 86400_000) return 'day'
  if (g <= 20 * 86400_000) return 'week'
  return 'month'
}

// A day or time without a zone ('2026-12-26', '2026-12-26T15:00') is the store's own clock: it reads the same in every zone.
const WALL_CLOCK = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/

export function formatBucket(iso: string, bucket: TrendBucket, full: boolean, { locale = 'en', weekOf = englishWeekOf }: BucketWords = {}): string {
  const wall = WALL_CLOCK.test(iso)
  const d = new Date(wall ? `${iso.length === 10 ? `${iso}T00:00` : iso}Z` : iso)
  if (isNaN(d.getTime())) return iso
  const show = (options: Intl.DateTimeFormatOptions) => (wall ? formatDate(d, locale, { ...options, timeZone: 'UTC' }) : localDate(d, locale, options))
  const day = show({ day: 'numeric', month: 'short' })
  if (bucket === 'hour') {
    const start = show({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    return full ? `${day}, ${start}` : start
  }
  if (bucket === 'month') return show({ month: 'short', year: full ? 'numeric' : '2-digit' })
  if (bucket === 'week') return full ? weekOf(day) : day
  return full ? show({ weekday: 'short', day: 'numeric', month: 'short' }) : day
}

/**
 * Hand-rolled SVG trend chart (no chart library). Plots several representations
 * of the same order time series in one graph — revenue (area), orders (bars),
 * and paid-orders / AOV / units / customers (lines). Series map to one of TWO
 * shared axes by magnitude: money (₹, left) and counts (right). Toggle each
 * series via chips. Hovering (or arrow keys once focused) snaps a crosshair to
 * the nearest bucket and shows every visible series' value for it.
 */
export function TrendChart({
  points,
  height = 240,
  bucket,
  series,
  ariaLabel,
}: {
  points: OrderTrendPoint[] | ChartPoint[]
  height?: number
  bucket?: TrendBucket
  /** Series to plot; defaults to the order series (revenue, orders, ...). */
  series?: SeriesDef[]
  ariaLabel?: string
}) {
  const tk = useTranslations('admin.kit')
  const words: BucketWords = { locale: useLocale(), weekOf: day => tk('charts.weekOf', { day }) }
  const currency = useStoreConfig().region?.currency
  // i18n-keys: admin.kit.charts.series.*
  const SERIES_DEFS = series ?? SERIES.map(s => ({ ...s, label: tk(`charts.series.${s.key}`) }))
  const [active, setActive] = useState<Record<SeriesKey, boolean>>(() =>
    Object.fromEntries(SERIES_DEFS.map((s, i) => [s.key, s.on ?? i < 2]))
  )
  const [hover, setHover] = useState<number | null>(null)
  const canvasRef = useRef<HTMLDivElement>(null)

  if (!points.length) {
    return (
      <div className="flex items-center justify-center text-xs text-foreground-muted" style={{ height }}>
        {tk('charts.noDataShort')}
      </div>
    )
  }

  // Normalized 0..100 coordinate space in BOTH axes so the SVG can stretch to any
  // width/height (preserveAspectRatio="none") and still fill the container fully.
  // Axis labels, markers and the tooltip are HTML positioned by percentage, so they
  // never distort with the stretch.
  const n = points.length
  const val = (p: OrderTrendPoint | ChartPoint, key: SeriesKey) => {
    const v = (p as ChartPoint)[key]
    return typeof v === 'number' && isFinite(v) ? v : 0
  }
  const px = (i: number) => plotX(i, n)

  const activeSeries = SERIES_DEFS.filter(s => active[s.key])
  const hasMoney = activeSeries.some(s => s.axis === 'money')
  const hasCount = activeSeries.some(s => s.axis === 'count')
  const GRID = 4
  const axisStep = (axis: Axis) => {
    const keys = activeSeries.filter(s => s.axis === axis).map(s => s.key)
    return gridStep(Math.max(0, ...points.flatMap(p => keys.map(k => val(p, k)))), GRID, axis === 'count')
  }
  const steps = { money: axisStep('money'), count: axisStep('count') }
  const pyFor = (s: SeriesDef) => (v: number) => plotY(v / (steps[s.axis] * GRID))
  const slot = 98 / Math.max(1, n)
  const barW = Math.min(2.5, Math.max(0.5, slot * 0.45))

  const gran = bucket ?? inferBucket(points)
  const fmtTick = (iso: string) => formatBucket(iso, gran, false, words)
  const fmtFull = (iso: string) => formatBucket(iso, gran, true, words)
  const fmtVal = (v: number, axis: Axis) =>
    axis === 'money' ? rs(v, currency) : numStr(Math.round(v), currency)

  const gridPY = (t: number) => plotY(t / GRID)
  const marks = (axis: Axis) => Array.from({ length: GRID + 1 }, (_, t) => ({ at: gridPY(t), text: compact(t * steps[axis], currency) }))

  const nearestIndex = (clientX: number): number | null => {
    const el = canvasRef.current
    if (!el) return null
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return null
    if (n === 1) return 0
    const xPct = ((clientX - rect.left) / rect.width) * 100
    const t = (xPct - 1) / 98
    return Math.min(n - 1, Math.max(0, Math.round(t * (n - 1))))
  }
  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const i = nearestIndex(e.clientX)
    if (i !== null && i !== hover) setHover(i)
  }
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      setHover(h => Math.min(n - 1, (h ?? -1) + 1))
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setHover(h => Math.max(0, (h ?? n) - 1))
    } else if (e.key === 'Escape') setHover(null)
  }
  const hp = hover !== null ? points[hover] : null
  const hx = hover !== null ? px(hover) : 0
  const tipOnLeft = hx > 55
  const canvasStyle = { left: hasMoney ? 40 : 4, right: hasCount ? 40 : 4 }

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-wrap items-center gap-2 max-md:gap-y-3">
        {SERIES_DEFS.map(s => (
          <SeriesChip
            key={s.key}
            label={s.label}
            color={s.color}
            activeState={active[s.key]}
            onClick={() => setActive(a => ({ ...a, [s.key]: !a[s.key] }))}
          />
        ))}
      </div>

      <div dir="ltr" className="[container-type:inline-size]">
      <div className="relative" style={{ height }}>
        {hasMoney && <Scale side="start" marks={marks('money')} />}
        {hasCount && <Scale side="end" marks={marks('count')} />}

        {/* The stretchable chart canvas, also the hover surface: the whole plot is the hit target. */}
        <div
          ref={canvasRef}
          className="absolute top-0 outline-none rounded focus-visible:ring-2 focus-visible:ring-accent-500/50 touch-pan-y"
          style={{ ...canvasStyle, bottom: 20 }}
          role="img"
          aria-label={tk('charts.keyboardHint', { label: ariaLabel ?? tk('charts.revenueOrders') })}
          tabIndex={0}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          // A finger lifted also "leaves": the reading it tapped stays until the chart loses the focus.
          onPointerLeave={e => e.pointerType === 'mouse' && setHover(null)}
          onKeyDown={onKey}
          onBlur={() => setHover(null)}
        >
          <svg viewBox="0 0 100 100" className="w-full h-full block" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgb(16 185 129)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="rgb(16 185 129)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {Array.from({ length: GRID + 1 }, (_, t) => (
              <line
                key={`hg${t}`}
                x1={0}
                y1={gridPY(t)}
                x2={100}
                y2={gridPY(t)}
                className="stroke-border-default"
                strokeWidth={0.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {dateTicks(n).map(({ i, wide }) => (
              <line
                key={`vg${i}`}
                x1={px(i)}
                y1={3}
                x2={px(i)}
                y2={97}
                className={`stroke-border-default ${wide ? WIDE_ONLY : ''}`}
                strokeWidth={0.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {activeSeries
              .filter(s => s.kind === 'bar')
              .map(s => {
                const y = pyFor(s)
                return points.map((p, i) => {
                  const yv = y(val(p, s.key))
                  const h = 97 - yv
                  return (
                    <rect
                      key={`${s.key}${i}`}
                      x={px(i) - barW / 2}
                      y={yv}
                      width={barW}
                      height={Math.max(0, h)}
                      rx={0.4}
                      fill={s.color}
                      fillOpacity={hover === i ? 0.7 : 0.35}
                    />
                  )
                })
              })}
            {activeSeries
              .filter(s => s.kind === 'area')
              .map(s => {
                const y = pyFor(s)
                const line = points.map((p, i) => `${px(i)},${y(val(p, s.key))}`).join(' ')
                return (
                  <g key={s.key}>
                    <polygon
                      points={`${px(0)},97 ${line} ${px(n - 1)},97`}
                      fill="url(#trendFill)"
                    />
                    <polyline
                      points={line}
                      fill="none"
                      stroke={s.color}
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                )
              })}
            {activeSeries
              .filter(s => s.kind === 'line')
              .map(s => {
                const y = pyFor(s)
                const line = points.map((p, i) => `${px(i)},${y(val(p, s.key))}`).join(' ')
                return (
                  <polyline
                    key={s.key}
                    points={line}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                )
              })}

            {hover !== null && (
              <line
                x1={hx}
                y1={3}
                x2={hx}
                y2={97}
                className="stroke-foreground-muted"
                strokeWidth={1}
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>

          {hp &&
            activeSeries
              .filter(s => s.kind !== 'bar')
              .map(s => (
                <span
                  key={`m${s.key}`}
                  className="absolute w-2.5 h-2.5 rounded-full border-2 border-surface-elevated pointer-events-none"
                  style={{
                    left: `${hx}%`,
                    top: `${pyFor(s)(val(hp, s.key))}%`,
                    transform: 'translate(-50%, -50%)',
                    background: s.color,
                  }}
                />
              ))}

          {hp && (
            <div
              className="absolute top-2 z-10 pointer-events-none min-w-[9rem] max-w-full rounded-lg bg-surface-elevated ring-1 ring-border-default shadow-lg px-3 py-2 text-xs [transform:translateX(var(--beside))] [@container_(max-width:28rem)]:[transform:translateX(var(--inside))]"
              style={{ left: `${hx}%`, '--beside': tipOnLeft ? 'calc(-100% - 10px)' : '10px', '--inside': `-${hx}%` } as React.CSSProperties}
            >
              <p className="font-semibold text-foreground mb-1.5 whitespace-nowrap">{fmtFull(hp.label)}</p>
              {activeSeries.length === 0 ? (
                <p className="text-foreground-muted whitespace-nowrap">{tk('charts.turnOnSeries')}</p>
              ) : (
                <ul className="space-y-1">
                  {activeSeries.map(s => (
                    <li key={s.key} className="flex items-center gap-2 whitespace-nowrap [@container_(max-width:28rem)]:whitespace-normal">
                      <span className="w-3 h-0.5 rounded-full shrink-0" style={{ background: s.color }} />
                      <span className="font-bold tabular-nums text-foreground">{fmtVal(val(hp, s.key), s.axis)}</span>
                      <span className="text-foreground-muted">{s.label}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <Dates n={n} text={i => fmtTick(points[i].label)} style={canvasStyle} />
      </div>
      </div>
    </div>
  )
}

function SeriesChip({
  label,
  color,
  activeState,
  onClick,
}: {
  label: string
  color: string
  activeState: boolean
  onClick: () => void
}) {
  const bg = `color-mix(in srgb, ${color} 14%, transparent)`
  const bgHover = `color-mix(in srgb, ${color} 22%, transparent)`
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={activeState}
      className={`hit-44 relative inline-flex items-center px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors max-md:min-h-control ${
        activeState ? '' : 'border-transparent text-foreground-muted opacity-55 hover:opacity-100'
      }`}
      style={activeState ? { background: bg, borderColor: color, color } : undefined}
      onMouseEnter={
        activeState
          ? e => {
              e.currentTarget.style.background = bgHover
            }
          : undefined
      }
      onMouseLeave={
        activeState
          ? e => {
              e.currentTarget.style.background = bg
            }
          : undefined
      }
    >
      {label}
    </button>
  )
}

/**
 * Hand-rolled SVG donut for 2–4 segment splits (payment mode, buyer type, etc.).
 * Renders proportional arcs with a centered total and a legend, which goes below the ring where its names don't fit beside it.
 */
export function DonutSplit({
  segments,
  centerLabel,
  centerValue,
  size = 140,
  pie,
}: {
  segments: { label: string; value: number; color: string }[]
  centerLabel?: string
  centerValue?: string
  size?: number
  /** A full pie instead of a ring. */
  pie?: boolean
}) {
  const total = segments.reduce((s, x) => s + x.value, 0)
  const R = size / 2
  const stroke = pie ? R : size * 0.16
  const r = R - stroke / 2
  const circ = 2 * Math.PI * r
  let offset = 0

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
        <circle
          cx={R}
          cy={R}
          r={r}
          fill="none"
          stroke="currentColor"
          className="text-surface-secondary"
          strokeWidth={stroke}
        />
        {total > 0 &&
          segments.map((seg, i) => {
            const frac = seg.value / total
            const dash = frac * circ
            const el = (
              <circle
                key={i}
                cx={R}
                cy={R}
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={stroke}
                strokeDasharray={`${dash} ${circ - dash}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
              />
            )
            offset += dash
            return el
          })}
      </svg>
      <div className="min-w-0">
        {(centerValue || centerLabel) && (
          <div className="mb-1.5">
            {centerValue && (
              <p className="text-lg font-bold text-foreground leading-none tabular-nums [overflow-wrap:anywhere]">{centerValue}</p>
            )}
            {centerLabel && <p className="text-xs text-foreground-muted">{centerLabel}</p>}
          </div>
        )}
        <ul className="space-y-1">
          {segments.map((seg, i) => {
            const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0
            return (
              <li key={i} className="flex items-center gap-2 text-xs">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: seg.color }} />
                <span className="text-foreground-secondary flex-1 min-w-0 [overflow-wrap:anywhere]">{seg.label}</span>
                <span className="text-foreground font-semibold tabular-nums">{pct}%</span>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

/**
 * Ranked horizontal bars (top categories / brands / products). Generalizes the
 * dashboard's top-products bar pattern.
 */
export function RankedBars({
  items,
  unit,
  barClass = 'bg-accent-500',
}: {
  items: { name: string; value: number; sub?: string }[]
  unit?: string
  barClass?: string
}) {
  const tk = useTranslations('admin.kit')
  const currency = useStoreConfig().region?.currency
  if (!items.length) return <p className="text-xs text-foreground-muted">{tk('charts.noData')}</p>
  const unitWord = unit ?? tk('charts.units')
  const max = Math.max(1, ...items.map(i => i.value))
  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-3">
          <span className="text-xs font-bold text-foreground-muted w-4 shrink-0">{i + 1}</span>
          <div className="flex-1 min-w-0">
            {/* A phone wraps a long name rather than cutting it. */}
            <p title={it.name} className="text-xs font-medium text-foreground truncate max-md:whitespace-normal max-md:break-words">{it.name}</p>
            <div className="mt-1 h-1.5 bg-surface-secondary rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${barClass}`}
                style={{ width: `${Math.max(3, Math.round((it.value / max) * 100))}%` }}
              />
            </div>
          </div>
          <div className="text-end shrink-0">
            <p className="text-xs font-semibold text-foreground tabular-nums">
              {it.sub || tk('charts.valueUnit', { value: numStr(it.value, currency), unit: unitWord })}
            </p>
          </div>
        </div>
      ))}
    </div>
  )
}

/** 24 thin bars, one per hour of the day, busiest hour highlighted. */
export function HourBars({ counts, tone = 'accent', unit }: { counts: number[]; tone?: 'accent' | 'sky'; unit?: string }) {
  const tk = useTranslations('admin.kit')
  const abroad = useStoreConfig().region?.isIndia === false
  const unitWord = unit ?? tk('charts.orders')
  const max = Math.max(1, ...counts)
  const peak = counts.indexOf(max)
  const total = counts.reduce((s, n) => s + n, 0)
  const barPeak = tone === 'sky' ? 'bg-sky-500' : 'bg-accent-500'
  const barRest = tone === 'sky' ? 'bg-sky-500/40' : 'bg-accent-500/45'
  return (
    <div>
      <div className="flex items-end gap-[3px] h-16">
        {counts.map((n, h) => (
          <div key={h} className="flex-1 flex flex-col justify-end h-full" title={tk('charts.hourTitle', { hour: String(h).padStart(2, '0'), value: n, unit: unitWord })}>
            <div
              className={`w-full rounded-sm ${total > 0 && h === peak ? barPeak : barRest}`}
              style={{ height: `${Math.max(n > 0 ? 6 : 2, Math.round((n / max) * 100))}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-foreground-muted mt-1 tabular-nums">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
      <p className="text-xs text-foreground-secondary mt-2">
        {total > 0
          ? tk(abroad ? 'abroad.busiestHour' : 'charts.busiestHour', { from: String(peak).padStart(2, '0'), to: String(peak + 1).padStart(2, '0'), max: numStr(max), unit: unitWord })
          : tk('charts.noUnit', { unit: unitWord })}
      </p>
    </div>
  )
}

export const FUNNEL_STAGES = [
  { key: 'pending', label: 'Pending', dot: 'bg-amber-500' },
  { key: 'processing', label: 'Processing', dot: 'bg-blue-500' },
  { key: 'shipped', label: 'Shipped', dot: 'bg-indigo-500' },
  { key: 'out_for_delivery', label: 'Out for Delivery', dot: 'bg-violet-500' },
  { key: 'delivered', label: 'Delivered', dot: 'bg-accent-500' },
  { key: 'cancelled', label: 'Cancelled', dot: 'bg-red-500' },
] as const

/** Order status funnel: a segmented bar plus one linked count per stage. */
export function FunnelBar({ counts, hrefFor }: { counts: Record<string, number>; hrefFor: (key: string) => string }) {
  const tk = useTranslations('admin.kit')
  // i18n-keys: admin.kit.charts.funnel.*
  const stageLabel = (key: string) => tk(`charts.funnel.${key}`)
  const total = FUNNEL_STAGES.reduce((s, st) => s + (counts[st.key] || 0), 0)
  return (
    <div className="space-y-3">
      <div className="flex gap-1 h-2.5">
        {FUNNEL_STAGES.map(st => {
          const v = counts[st.key] || 0
          const name = `${stageLabel(st.key)}: ${v}${total ? ` (${Math.round((v / total) * 100)}%)` : ''}`
          return (
            <Link
              key={st.key}
              href={hrefFor(st.key)}
              className={`${st.dot} rounded-full hover:opacity-80 transition-opacity`}
              style={{ flexGrow: v || 0.15 }}
              title={name}
              aria-label={name}
            />
          )
        })}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
        {FUNNEL_STAGES.map(st => (
          // phone-controls: keep (a two-line stage tile, taller than 44)
          <Link key={st.key} href={hrefFor(st.key)} className="group min-w-0 rounded-lg px-2 py-1.5 hover:bg-surface-secondary transition-colors">
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
              <span title={stageLabel(st.key)} className="text-xs text-foreground-muted truncate group-hover:text-foreground transition-colors">{stageLabel(st.key)}</span>
            </div>
            <p className="text-base font-bold tabular-nums mt-0.5 text-foreground">{counts[st.key] || 0}</p>
          </Link>
        ))}
      </div>
    </div>
  )
}

/** Legend rows that link somewhere (beside a donut). */
export function LinkedLegend({ items }: { items: { label: string; value: string; color: string; href: string }[] }) {
  return (
    <ul className="mt-3 space-y-0.5">
      {items.map((it, i) => (
        <li key={i}>
          <Link href={it.href} className="flex items-center gap-2 text-xs rounded-md px-1 -mx-1 h-control-sm whitespace-nowrap hover:bg-surface-secondary transition-colors">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: it.color }} />
            <span title={it.label} className="text-foreground-secondary flex-1 min-w-0 truncate">{it.label}</span>
            <span className="text-foreground font-semibold tabular-nums">{it.value}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
