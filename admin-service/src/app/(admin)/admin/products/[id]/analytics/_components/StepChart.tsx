'use client'

import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { formatBucket } from '@/components/admin/kit'
import { addDays, spanDays, type Period } from '@/lib/overview/period'
import type { PriceStep } from '@/lib/catalog/product-insights-shared'

export interface StepLine {
  key: string
  label: string
  color: string
  steps: PriceStep[]
}
export interface StepBar {
  from: string
  to: string
  value: number
}
export interface TipRow {
  label: string
  value: string
  color?: string
}

const ROWS = 4
const WIDE_ONLY = '[@container_(max-width:28rem)]:hidden'
const TOP = 4
const y = (share: number) => TOP + (1 - share) * (100 - TOP)

/** The next number that reads round: 1, 2, 5 or 10 times a power of ten, 25 and 250 too (`close`: 15, 30 and 40 as well);
 * no less than 1 when `whole`. */
function round(v: number, whole = false, close = false): number {
  if (!(v > 0)) return 1
  const pow = 10 ** Math.floor(Math.log10(whole ? Math.max(1, v) : v))
  return (pow < 10 ? [1, 2, 5] : close ? [1, 1.5, 2, 2.5, 3, 4, 5] : [1, 2, 2.5, 5]).map(s => s * pow).find(s => s >= v - 1e-9) ?? 10 * pow
}

/** The scale of the lines: around the prices there were, or from nothing up (`zero`). */
export function scaleOf(values: number[], zero: boolean): { base: number; step: number } {
  const high = Math.max(...values)
  const low = zero ? 0 : Math.min(...values)
  const air = zero ? 0 : (high - low || high * 0.2) / 4
  let step = round((high - low + 2 * air) / ROWS, false, zero)
  let base = Math.max(0, Math.floor((low - air) / step) * step)
  while (base + ROWS * step < high) {
    step = round(step * 1.01)
    base = Math.max(0, Math.floor((low - air) / step) * step)
  }
  return { base, step }
}

/** The value of a line on a day; null before its first step and where there was no price. */
export const valueOn = (steps: PriceStep[], day: string) => steps.filter(s => s.day <= day).at(-1)?.value ?? null

/**
 * Prices as steps over the days of a period, each standing until the next one, with what was sold as bars behind them.
 * The kit's charts draw a price as a slope between two days, which it never was. Touch, hover or arrow keys read a day.
 */
export function StepChart({
  period,
  lines,
  bars,
  barColor,
  barLabel,
  marks = [],
  zero = false,
  format,
  tip,
  label,
}: {
  period: Period
  lines: StepLine[]
  bars?: StepBar[]
  barColor?: string
  barLabel?: string
  /** Days with a ring on the first line. */
  marks?: string[]
  zero?: boolean
  /** A number on the lines' scale. */
  format: (v: number) => string
  /** What is read of a bar, or of a day where there are none. */
  tip: (from: string, to: string) => TipRow[]
  label: string
}) {
  const tk = useTranslations('admin.kit')
  const locale = useLocale()
  const [hover, setHover] = useState<number | null>(null)
  const plot = useRef<HTMLDivElement>(null)

  const days = spanDays(period)
  const x = (day: string) => ((spanDays({ from: period.from, to: day }) - 1) / days) * 100
  const values = lines.flatMap(l => l.steps.flatMap(s => (s.value == null ? [] : [s.value])))
  const { base, step } = values.length ? scaleOf(values, zero) : { base: 0, step: 1 }
  const at = (v: number) => y((v - base) / (step * ROWS))
  const most = Math.max(0, ...(bars ?? []).map(b => b.value))
  const barStep = round(most / ROWS, true)

  const slots = bars ?? Array.from({ length: days }, (_, i) => ({ from: addDays(period.from, i), to: addDays(period.from, i) }))
  const middle = (s: { from: string; to: string }) => (x(s.from) + x(s.to) + 100 / days) / 2
  const nearest = (clientX: number) => {
    const box = plot.current?.getBoundingClientRect()
    if (!box?.width) return null
    const day = addDays(period.from, Math.min(days - 1, Math.max(0, Math.floor(((clientX - box.left) / box.width) * days))))
    const i = slots.findIndex(s => day >= s.from && day <= s.to)
    return i < 0 ? null : i
  }
  const onPointer = (e: PointerEvent<HTMLDivElement>) => setHover(nearest(e.clientX))
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = slots.length - 1
    if (e.key === 'ArrowRight') setHover(h => Math.min(last, (h ?? -1) + 1))
    else if (e.key === 'ArrowLeft') setHover(h => Math.max(0, (h ?? last + 1) - 1))
    else if (e.key === 'Escape') setHover(null)
    else return
    e.preventDefault()
  }

  const path = (steps: PriceStep[]) =>
    steps
      .map((s, i) => {
        if (s.value == null) return ''
        const end = steps[i + 1] ? x(steps[i + 1].day) : 100
        return `${steps[i - 1]?.value == null ? 'M' : 'L'}${x(s.day)} ${at(s.value)}H${end}`
      })
      .join('')
  const day = (iso: string, full = false) => formatBucket(iso, 'day', full, { locale })
  const few = Math.min(days, 7)
  const ticks = [...new Set(Array.from({ length: few }, (_, k) => Math.round((k / Math.max(1, few - 1)) * (days - 1))))]
  const picked = hover == null ? null : slots[hover]
  const hx = picked ? middle(picked) : 0
  const gutter: CSSProperties = { left: values.length ? 48 : 0, right: bars ? 32 : 0 }
  const grid = Array.from({ length: ROWS + 1 }, (_, k) => k)

  return (
    <div>
      <div dir="ltr" className="[container-type:inline-size]">
        <div className="relative h-60 max-md:h-52">
          {values.length > 0 &&
            grid.map(k => (
              <span key={k} className="absolute start-0 w-11 -translate-y-1/2 truncate text-end text-[11px] tabular-nums text-foreground-muted" style={{ top: `calc((100% - 20px) * ${y(k / ROWS) / 100})` }}>
                {format(base + k * step)}
              </span>
            ))}
          {bars &&
            grid.map(k => (
              <span key={k} className="absolute end-0 w-7 -translate-y-1/2 truncate text-start text-[11px] tabular-nums text-foreground-muted" style={{ top: `calc((100% - 20px) * ${y(k / ROWS) / 100})` }}>
                {k * barStep}
              </span>
            ))}
          <div
            ref={plot}
            className="absolute top-0 touch-pan-y rounded outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
            style={{ ...gutter, bottom: 20 }}
            role="img"
            aria-label={tk('charts.keyboardHint', { label })}
            tabIndex={0}
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            // A finger lifted also "leaves": what it tapped stays until the chart loses the focus.
            onPointerLeave={e => e.pointerType === 'mouse' && setHover(null)}
            onKeyDown={onKey}
            onBlur={() => setHover(null)}
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="block h-full w-full" aria-hidden="true">
              {grid.map(k => (
                <line key={k} x1={0} x2={100} y1={y(k / ROWS)} y2={y(k / ROWS)} className="stroke-border-default" strokeWidth={0.5} vectorEffect="non-scaling-stroke" />
              ))}
              {bars?.map((b, i) => {
                const width = x(b.to) + 100 / days - x(b.from)
                const top = y(b.value / (barStep * ROWS))
                return b.value > 0 && <rect key={b.from} data-bar={b.value} x={x(b.from) + width * 0.15} width={width * 0.7} y={top} height={100 - top} fill={barColor} fillOpacity={hover === i ? 0.7 : 0.4} />
              })}
              {lines.map(l => (
                <path key={l.key} data-line={l.key} d={path(l.steps)} fill="none" stroke={l.color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
              ))}
              {picked && <line x1={hx} x2={hx} y1={TOP} y2={100} className="stroke-foreground-muted" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
            </svg>
            {marks.map(m => {
              const v = valueOn(lines[0]?.steps ?? [], m)
              return (
                v != null && (
                  <span
                    key={m}
                    data-mark={m}
                    className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-surface-elevated"
                    style={{ left: `${x(m)}%`, top: `${at(v)}%`, borderColor: lines[0].color }}
                  />
                )
              )
            })}
            {picked && (
              <div
                className="pointer-events-none absolute top-2 z-10 min-w-[9rem] max-w-full rounded-lg bg-surface-elevated px-3 py-2 text-xs shadow-lg ring-1 ring-border-default [transform:translateX(var(--beside))] [@container_(max-width:28rem)]:[transform:translateX(var(--inside))]"
                style={{ left: `${hx}%`, '--beside': hx > 55 ? 'calc(-100% - 10px)' : '10px', '--inside': `-${hx}%` } as CSSProperties}
              >
                <p className="mb-1.5 whitespace-nowrap font-semibold text-foreground">{picked.from === picked.to ? day(picked.from, true) : `${day(picked.from)} – ${day(picked.to)}`}</p>
                <ul className="space-y-1">
                  {tip(picked.from, picked.to).map(r => (
                    <li key={r.label} className="flex items-center gap-2 whitespace-nowrap [@container_(max-width:28rem)]:whitespace-normal">
                      <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: r.color }} />
                      <span className="font-bold tabular-nums text-foreground">{r.value}</span>
                      <span className="text-foreground-muted">{r.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="absolute bottom-0 h-5" style={gutter}>
            {ticks.map((i, k) => (
              <span
                key={i}
                className={`absolute whitespace-nowrap text-[11px] text-foreground-muted ${ticks.length > 4 && (ticks.length - 1 - k) % 2 ? WIDE_ONLY : ''}`}
                style={{ left: `${((i + 0.5) / days) * 100}%`, transform: `translateX(${k === 0 ? '0' : k === ticks.length - 1 ? '-100%' : '-50%'})` }}
              >
                {day(addDays(period.from, i))}
              </span>
            ))}
          </div>
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-muted">
        {lines.map(l => (
          <li key={l.key} className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 rounded-full" style={{ background: l.color }} /> {l.label}
          </li>
        ))}
        {bars && (
          <li className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm opacity-60" style={{ background: barColor }} /> {barLabel}
          </li>
        )}
      </ul>
    </div>
  )
}
