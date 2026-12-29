'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { signOf } from '@/components/admin/kit/format'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { RevenueTrend } from '@/lib/queries'
import AdminSelect from '@/components/admin/AdminSelect'
import { useOwnCard } from '@/components/admin/kit/own-card'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { labelAt, labelStep, PHONE_LABEL, usePhoneWidth } from '@/components/admin/kit/chart-size'

// Hand-rolled inline-SVG multi-line chart (no charting library — matches the house style in
// TrafficClient.tsx). One line per order source, with a period selector, legend, and a hover
// tooltip showing per-source revenue for the hovered month.

const VIEW_W = 560
const VIEW_H = 140
// Tight padding so the lines use as much width as possible (left just clears the Y labels).
const PAD = { top: 10, right: 8, bottom: 20, left: 34 }

/** `query`: the list's filters, kept when the period changes. */
export default function RevenueTrendChart({ data: initial, query = '' }: { data: RevenueTrend; query?: string }) {
  const t = useTranslations('admin.commerce')
  const formatters = useStoreFormatters()
  const sign = signOf(useStoreConfig().region?.currency)
  const periods = [
    { value: '3m', label: t('revenueChart.months3') },
    { value: '6m', label: t('revenueChart.months6') },
    { value: '12m', label: t('revenueChart.months12') },
    { value: 'ytd', label: t('revenueChart.thisYear') },
    { value: 'all', label: t('revenueChart.allTime') },
  ]
  const shortMonth = (m: string) => {
    if (!m) return ''
    const [y, mm] = m.split('-')
    return formatters.date(new Date(Date.UTC(Number(y), Number(mm) - 1, 1)), { month: 'short' })
  }
  const [data, setData] = useState<RevenueTrend>(initial)
  const [period, setPeriod] = useState('12m')
  const [loading, setLoading] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const [box, phoneW] = usePhoneWidth()
  const { attrs, note, titleIcon } = useOwnCard()
  // A refresh brings the server's 12 months again; another period reads again quietly on a live refresh.
  const [seen, setSeen] = useState(initial)
  if (seen !== initial) {
    setSeen(initial)
    if (period === '12m') setData(initial)
  }
  useLiveRefresh(() => {
    if (period !== '12m') void read(period)
  })

  const { months, series } = data
  const activeSeries = series.filter(s => s.points.some(p => p > 0))
  const hasData = months.length > 0 && activeSeries.length > 0

  const maxY = Math.max(1, ...series.flatMap(s => s.points))
  // Phones draw at the box's size (160 px high) with 11 px labels; from md up the fixed viewBox stretches as before.
  const W = phoneW ?? VIEW_W
  const H = phoneW ? 160 : VIEW_H
  const fs = phoneW ? PHONE_LABEL : 9
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom

  const x = (i: number) => PAD.left + (months.length <= 1 ? plotW / 2 : (i / (months.length - 1)) * plotW)
  const y = (v: number) => PAD.top + plotH - (v / maxY) * plotH
  const yTicks = [0, maxY / 2, maxY]
  // Label every month when few, else thin them out to avoid crowding.
  const names = months.map(shortMonth)
  const xStep = labelStep(months.length, plotW / Math.max(1, months.length - 1), Math.max(0, ...names.map(n => n.length)), fs)

  async function read(p: string) {
    try {
      const res = await fetch(`/api/admin/orders/revenue-trend?period=${p}${query ? `&${query}` : ''}`)
      if (res.ok) {
        const json = await res.json()
        if (json.trend) setData(json.trend)
      }
    } catch {
      /* keep previous data on failure */
    }
  }

  async function changePeriod(p: string) {
    setPeriod(p)
    setLoading(true)
    setHover(null)
    try {
      await read(p)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div {...attrs} className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 h-full flex flex-col overflow-hidden">
      <div className="flex items-center justify-between mb-2 flex-shrink-0 gap-2">
        <p className="text-sm font-semibold text-foreground max-md:flex-1">
          {titleIcon}
          {t('revenueChart.title')}
          {note}
        </p>
        <div className="flex items-center gap-1.5 max-md:min-w-0">
          <span className="text-xs text-foreground-muted hidden sm:inline">{t('revenueChart.bySource')}</span>
          <AdminSelect
            xs
            value={period}
            options={periods}
            onChange={changePeriod}
            disabled={loading}
            className="w-28 max-md:w-auto max-md:min-w-0"
          />
        </div>
      </div>

      {!hasData ? (
        <div className="flex-1 flex items-center justify-center text-sm text-foreground-muted">
          {loading ? t('revenueChart.loading') : t('revenueChart.empty')}
        </div>
      ) : (
        <>
          <div ref={box} dir="ltr" className={`relative flex-1 min-h-0 max-md:h-40 max-md:flex-none transition-opacity ${loading ? 'opacity-50' : ''}`}>
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full" preserveAspectRatio="none">
              {yTicks.map((tick, i) => (
                <g key={i}>
                  <line
                    x1={PAD.left}
                    x2={W - PAD.right}
                    y1={y(tick)}
                    y2={y(tick)}
                    className="stroke-border-default"
                    strokeWidth={1}
                    strokeDasharray={i === 0 ? undefined : '3 3'}
                  />
                  <text x={PAD.left - 4} y={y(tick) + Math.round(fs / 3)} textAnchor="end" className="fill-foreground-muted" fontSize={fs}>
                    {tick >= 1000 ? `${Math.round(tick / 1000)}k` : Math.round(tick)}
                  </text>
                </g>
              ))}

              {months.map(
                (m, i) =>
                  (months.length - 1 - i) % xStep === 0 && (
                    <text
                      key={m}
                      {...labelAt(i, months.length, x(i), W)}
                      y={H - 6}
                      className="fill-foreground-muted"
                      fontSize={fs}
                    >
                      {names[i]}
                    </text>
                  )
              )}

              {hover !== null && (
                <line
                  x1={x(hover)}
                  x2={x(hover)}
                  y1={PAD.top}
                  y2={PAD.top + plotH}
                  className="stroke-border-default"
                  strokeWidth={1}
                />
              )}

              {activeSeries.map(s => (
                <g key={s.source}>
                  <polyline
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={s.points.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
                  />
                  {s.points.map((v, i) => (
                    <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 3.5 : 2} fill={s.color} />
                  ))}
                </g>
              ))}

              {months.map((m, i) => (
                <rect
                  key={m}
                  x={x(i) - plotW / (2 * Math.max(1, months.length - 1 || 1))}
                  y={PAD.top}
                  width={Math.max(8, plotW / Math.max(1, months.length))}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              ))}
            </svg>

            {hover !== null && months[hover] && (
              <div
                className="absolute z-10 text-[11px] rounded px-2.5 py-2 shadow-lg pointer-events-none"
                style={{
                  backgroundColor: '#1e2030',
                  color: '#e2e8f0',
                  border: '1px solid rgba(255,255,255,0.08)',
                  left: `${(x(hover) / W) * 100}%`,
                  top: 0,
                  transform: 'translateX(-50%)',
                }}
              >
                <div className="font-semibold mb-1">
                  {shortMonth(months[hover])} {months[hover].split('-')[0]}
                </div>
                {activeSeries.map(s => (
                  <div key={s.source} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                    <span style={{ color: 'rgba(148,163,184,0.9)' }}>{s.label}</span>
                    <span className="ms-auto font-medium">{`${sign}${formatters.number(Math.round(s.points[hover]))}`}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 flex-shrink-0">
            {activeSeries.map(s => (
              <div key={s.source} className="flex items-center gap-1.5 text-xs text-foreground-secondary">
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                {s.label}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
