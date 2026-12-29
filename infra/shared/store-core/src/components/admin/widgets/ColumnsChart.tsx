'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from 'react'

// Bars over time, side by side or on top of each other, with lines over them: on the second scale when their unit is
// another. Drawn in the card's own pixels; a hover, a tap (it stays when the finger lifts) or the arrow keys read every
// value of a step. Phones: labels at 11 px, the colour key under the chart.

export interface ColSeries {
  key: string
  label: string
  color: string
  kind: 'bar' | 'line' | 'area'
  /** On the scale at the end side (a line of another unit than the bars). */
  right?: boolean
  values: (number | null)[]
  text: (v: number | null) => string
}

export interface ColumnsChartProps {
  labels: string[]
  series: ColSeries[]
  stack?: boolean
  /** Values written on the marks: each bar's tip (a stack's top), a line's last and highest point. */
  marks?: boolean
  legend?: boolean
  height: number
  /** A step's name, short on the axis and full in the readout. */
  step: (key: string, full: boolean) => string
  /** Tick text of each scale. */
  ticks: [(v: number) => string, (v: number) => string]
  ariaLabel: string
}

const PAD = { top: 12, bottom: 22, side: 44 }
const SURFACE = 'var(--color-surface-elevated, #fff)'
/** Text on the chart: 10 px, 11 on phones (infra/docs/MOBILE_UI.md). Marks are measured at the larger size. */
const TEXT = 'text-[10px] max-md:text-[11px]'
const MARK_PX = 11
/** Room a value written on a mark takes: about 0.6 of the font size a character, and a little air. */
export const markWidth = (text: string) => text.length * MARK_PX * 0.6 + 4

export function niceStep(span: number, count = 4): number {
  if (!(span > 0)) return 1
  const raw = span / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const f = raw / pow
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow
}

function useWidth(ref: RefObject<HTMLDivElement | null>): number {
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

/** A bar with a rounded end away from the baseline. */
function barPath(x: number, top: number, w: number, h: number, round: boolean): string {
  if (h <= 0.5 || w <= 0) return ''
  const r = round ? Math.min(4, w / 2, h) : 0
  return `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${top + h}Z`
}

/** A stack's height at step `i`: its positive parts. */
const stackTotal = (bars: ColSeries[], i: number) => bars.reduce((t, s) => t + Math.max(0, s.values[i] ?? 0), 0)

interface Scale {
  min: number
  max: number
  step: number
}

function scaleOf(values: number[]): Scale {
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  const step = niceStep(hi - lo || 1)
  return { min: Math.floor(lo / step) * step, max: Math.max(step, Math.ceil(hi / step) * step), step }
}

export function ColumnsChart({ labels, series, stack, marks, legend = true, height, step, ticks, ariaLabel }: ColumnsChartProps) {
  const box = useRef<HTMLDivElement>(null)
  const width = useWidth(box)
  const [hover, setHover] = useState<number | null>(null)
  const n = labels.length
  const bars = series.filter((s) => s.kind === 'bar')
  const left = series.filter((s) => !s.right)
  const right = series.filter((s) => s.right)
  const two = right.length > 0
  const v = (s: ColSeries, i: number) => s.values[i] ?? 0

  const leftVals = left.flatMap((s) => (s.kind === 'bar' && stack ? [] : s.values.map((x) => x ?? 0)))
  if (stack && bars.length) for (let i = 0; i < n; i++) leftVals.push(bars.filter((s) => !s.right).reduce((t, s) => t + Math.max(0, v(s, i)), 0))
  const scales: [Scale, Scale] = [scaleOf(leftVals), scaleOf(right.flatMap((s) => s.values.map((x) => x ?? 0)))]

  const plotL = PAD.side
  const plotR = Math.max(plotL + 10, width - (two ? PAD.side : 12))
  const plotW = plotR - plotL
  const plotH = Math.max(20, height - PAD.top - PAD.bottom)
  const band = n ? plotW / n : plotW
  const y = (val: number, s: Scale) => PAD.top + plotH * (1 - (val - s.min) / (s.max - s.min || 1))
  const cx = (i: number) => plotL + band * (i + 0.5)
  const scaleFor = (s: ColSeries) => scales[s.right ? 1 : 0]

  const shapes: ReactNode[] = []
  const tips: { x: number; y: number; text: string }[] = []
  const barW = stack || bars.length < 2 ? Math.min(24, band * 0.7) : Math.min(24, (band * 0.8 - 2 * (bars.length - 1)) / bars.length)
  // A value on a bar only where every one fits over its own bar: none at all rather than numbers on top of each other.
  const slot = stack || bars.length < 2 ? band : barW + 2
  const room = !!marks && bars.every((s) => labels.every((_, i) => s.values[i] == null || markWidth(s.text(stack ? stackTotal(bars, i) : s.values[i])) <= slot))
  for (let i = 0; i < n; i++) {
    if (stack) {
      let base = 0
      const parts = bars.filter((s) => Math.max(0, v(s, i)) > 0)
      parts.forEach((s, j) => {
        const val = Math.max(0, v(s, i))
        const top = y(base + val, scales[0])
        const bottom = y(base, scales[0]) - (j > 0 ? 2 : 0)
        shapes.push(<path key={`${s.key}${i}`} d={barPath(cx(i) - barW / 2, top, barW, bottom - top, j === parts.length - 1)} fill={s.color} opacity={hover == null || hover === i ? 1 : 0.55} />)
        base += val
      })
      if (room && parts.length) tips.push({ x: cx(i), y: y(base, scales[0]) - 4, text: bars[0].text(base) })
    } else {
      const total = bars.length * barW + 2 * (bars.length - 1)
      bars.forEach((s, j) => {
        const val = v(s, i)
        const sc = scaleFor(s)
        const zero = y(0, sc)
        const at = y(val, sc)
        const x = cx(i) - total / 2 + j * (barW + 2)
        shapes.push(<path key={`${s.key}${i}`} d={val >= 0 ? barPath(x, at, barW, zero - at, true) : barPath(x, zero, barW, at - zero, false)} fill={s.color} opacity={hover == null || hover === i ? 1 : 0.55} />)
        if (room && s.values[i] != null) tips.push({ x: x + barW / 2, y: Math.min(at, zero) - 4, text: s.text(s.values[i]) })
      })
    }
  }
  for (const s of series.filter((x) => x.kind !== 'bar')) {
    const sc = scaleFor(s)
    const pts = s.values.map((val, i) => (val == null ? null : ([cx(i), y(val, sc)] as const)))
    let d = ''
    let pen = false
    for (const p of pts) {
      if (!p) {
        pen = false
        continue
      }
      d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`
      pen = true
    }
    const real = pts.filter((p): p is readonly [number, number] => !!p)
    if (s.kind === 'area' && real.length > 1) shapes.push(<path key={`${s.key}a`} d={`${d}L${real[real.length - 1][0]},${y(0, sc)}L${real[0][0]},${y(0, sc)}Z`} fill={s.color} opacity={0.1} />)
    shapes.push(<path key={s.key} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)
    const last = real[real.length - 1]
    if (last) shapes.push(<circle key={`${s.key}e`} cx={last[0]} cy={last[1]} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />)
    if (marks && last) {
      const lastI = pts.lastIndexOf(last)
      tips.push({ x: last[0], y: last[1] - 8, text: s.text(s.values[lastI]) })
      const peak = s.values.reduce<number>((b, val, i) => (val != null && (b < 0 || val > (s.values[b] ?? -Infinity)) ? i : b), -1)
      if (peak >= 0 && peak !== lastI && pts[peak]) tips.push({ x: pts[peak]![0], y: pts[peak]![1] - 8, text: s.text(s.values[peak]) })
    }
  }

  const grid = (s: Scale) => {
    const out: number[] = []
    for (let t = s.min; t <= s.max + s.step / 2; t += s.step) out.push(+t.toFixed(10))
    return out
  }
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 64))))

  const at = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const i = Math.floor((e.clientX - r.left - plotL) / band)
    return i >= 0 && i < n ? i : null
  }
  // A mouse reads where it is; a finger reads where it taps or slides, and a tap on the same step puts the reading away.
  const move = (e: PointerEvent<SVGSVGElement>) => (e.pointerType === 'mouse' || e.buttons) && setHover(at(e))
  const tap = (e: PointerEvent<SVGSVGElement>) => {
    const i = at(e)
    setHover((h) => (e.pointerType !== 'mouse' && h === i ? null : i))
  }
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const dir = (e.key === 'ArrowRight') !== (getComputedStyle(e.currentTarget).direction === 'rtl') ? 1 : -1
      setHover((h) => Math.min(n - 1, Math.max(0, (h ?? (dir > 0 ? -1 : n)) + dir)))
    } else if (e.key === 'Escape') setHover(null)
  }

  return (
    <div className="flex min-w-0 flex-col">
      {legend && series.length > 1 && (
        <ul data-part="legend" className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground-secondary max-md:order-last max-md:mb-0 max-md:mt-2">
          {series.map((s) => (
            <li key={s.key} className="inline-flex items-center gap-1.5">
              {s.kind === 'line' ? <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: s.color }} /> : <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />}
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className="relative outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded-md" style={{ height }} tabIndex={0} role="group" aria-label={ariaLabel} onKeyDown={keys} onBlur={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} className="block touch-pan-y overflow-visible" onPointerDown={tap} onPointerMove={move} onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}>
            {grid(scales[0]).map((t) => (
              <g key={`l${t}`}>
                <line x1={plotL} x2={plotR} y1={y(t, scales[0])} y2={y(t, scales[0])} className="stroke-border-default" strokeWidth={1} />
                <text x={plotL - 6} y={y(t, scales[0])} dy="0.32em" textAnchor="end" className={`fill-foreground-muted ${TEXT} tabular-nums`}>
                  {ticks[0](t)}
                </text>
              </g>
            ))}
            {two &&
              grid(scales[1]).map((t) => (
                <text key={`r${t}`} x={plotR + 6} y={y(t, scales[1])} dy="0.32em" className={`fill-foreground-muted ${TEXT} tabular-nums`}>
                  {ticks[1](t)}
                </text>
              ))}
            {hover != null && <rect x={plotL + band * hover} y={PAD.top} width={band} height={plotH} className="fill-foreground" opacity={0.05} />}
            {shapes}
            {tips.map((tp, i) => (
              <text key={i} x={tp.x} y={tp.y} textAnchor="middle" className={`fill-foreground ${TEXT} font-medium tabular-nums`}>
                {tp.text}
              </text>
            ))}
            {labels.map((k, i) =>
              i % every === 0 ? (
                <text key={k} x={cx(i)} y={height - 6} textAnchor="middle" className={`fill-foreground-muted ${TEXT}`}>
                  {step(k, false)}
                </text>
              ) : null
            )}
          </svg>
        )}
        {hover != null && width > 0 && (
          <div role="status" className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-lg border border-border-default bg-surface-elevated px-3 py-2 text-xs shadow-lg" style={cx(hover) > width / 2 ? { right: width - cx(hover) + 8 } : { left: cx(hover) + 8 }}>
            <p className="mb-1 text-foreground-muted">{step(labels[hover], true)}</p>
            {series.map((s) => (
              <p key={s.key} className="flex items-center gap-2 whitespace-nowrap">
                <span aria-hidden className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.color }} />
                <span className="font-semibold tabular-nums text-foreground">{s.text(s.values[hover])}</span>
                <span className="text-foreground-muted">{s.label}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
