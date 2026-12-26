'use client'

import { useId, useState, type KeyboardEvent } from 'react'
import { useLocale } from 'next-intl'
import { formatDate, formatNumber } from '@jeffi/i18n'
import { PHONE_LABEL, usePhoneWidth } from '@/components/admin/kit/chart-size'

// A small daily line chart for counts (the kit's TrendLines formats values as rupees).

export interface ChartLine {
  key: string
  label: string
  color: string
  values: number[]
  dashed?: boolean
}

const W = 320
const H = 132
const PAD = { top: 8, right: 8, bottom: 18, left: 26 }

export const niceMax = (v: number) => {
  if (!(v > 0)) return 1
  const pow = 10 ** Math.floor(Math.log10(v))
  const f = v / pow
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow
}

export const countLabel = (v: number) => formatNumber(v, { maximumFractionDigits: 1 })

export default function LineChart({ dates, lines, ariaLabel }: { dates: string[]; lines: ChartLine[]; ariaLabel: string }) {
  const locale = useLocale()
  const uid = useId()
  const [hover, setHover] = useState<number | null>(null)
  // Phones draw at the box's width with 11 px labels; from md up the fixed viewBox scales as before.
  const [box, phoneW] = usePhoneWidth()
  const w = phoneW ?? W
  const pad = phoneW ? { ...PAD, bottom: 20, left: 34 } : PAD
  const fs = phoneW ? PHONE_LABEL : 8
  const plotW = w - pad.left - pad.right
  const plotH = H - pad.top - pad.bottom
  const n = dates.length
  const max = niceMax(Math.max(0, ...lines.flatMap(l => l.values)))
  const x = (i: number) => pad.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - (Math.max(0, v) / max) * plotH
  const day = (d: string, full = false) => formatDate(`${d.slice(0, 10)}T00:00:00Z`, locale, full ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }, 'UTC')
  const xTicks = [...new Set([0, Math.floor((n - 1) / 2), n - 1])].filter(i => i >= 0)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') setHover(h => Math.min(n - 1, (h ?? -1) + 1))
    else if (e.key === 'ArrowLeft') setHover(h => Math.max(0, (h ?? n) - 1))
    else if (e.key === 'Escape') setHover(null)
    else return
    e.preventDefault()
  }

  return (
    <div ref={box} dir="ltr" className="w-full">
      <div
        role="img"
        aria-label={ariaLabel}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
        onMouseLeave={() => setHover(null)}
        className="relative rounded outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        <svg viewBox={`0 0 ${w} ${H}`} className="block h-auto w-full" aria-hidden>
          {[0, max / 2, max].map((v, i) => (
            <g key={`${uid}y${i}`}>
              <line x1={pad.left} x2={w - pad.right} y1={y(v)} y2={y(v)} className="stroke-border-default" strokeWidth={0.75} strokeDasharray={i ? '3 3' : undefined} />
              <text x={pad.left - 4} y={y(v) + Math.round(fs / 3)} textAnchor="end" fontSize={fs} className="fill-foreground-muted">
                {countLabel(v)}
              </text>
            </g>
          ))}
          {xTicks.map(i => (
            <text key={`${uid}x${i}`} x={x(i)} y={H - 5} textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'} fontSize={fs} className="fill-foreground-muted">
              {day(dates[i])}
            </text>
          ))}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotH} className="stroke-border-default" strokeWidth={0.75} />}
          {lines.map(l => (
            <g key={l.key} data-line={l.key}>
              <polyline
                fill="none"
                stroke={l.color}
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={l.dashed ? '4 3' : undefined}
                points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
              />
              {hover !== null && l.values[hover] != null && <circle cx={x(hover)} cy={y(l.values[hover])} r={2.5} fill={l.color} />}
            </g>
          ))}
          {dates.map((d, i) => (
            <rect key={`${uid}h${d}`} x={x(i) - plotW / Math.max(2, 2 * (n - 1))} y={pad.top} width={plotW / Math.max(1, n - 1)} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {hover !== null && dates[hover] && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-lg bg-surface-elevated px-2.5 py-2 text-[11px] shadow-lg ring-1 ring-border-default"
            style={{ left: `${(x(hover) / w) * 100}%`, transform: `translateX(-${(x(hover) / w) * 100}%)` }}
          >
            <div className="mb-1 whitespace-nowrap font-semibold text-foreground">{day(dates[hover], true)}</div>
            {lines.map(l => (
              <div key={l.key} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: l.color }} />
                <span className="text-foreground-muted">{l.label}</span>
                <span className="ms-auto ps-2 font-semibold tabular-nums text-foreground">{countLabel(l.values[hover] ?? 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <ul className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {lines.map(l => (
          <li key={l.key} className="flex items-center gap-1.5 text-xs text-foreground-secondary">
            <span className={`inline-block w-3 shrink-0 ${l.dashed ? 'border-t-2 border-dashed' : 'h-0.5 rounded-full'}`} style={l.dashed ? { borderColor: l.color } : { background: l.color }} />
            {l.label}
          </li>
        ))}
      </ul>
    </div>
  )
}
