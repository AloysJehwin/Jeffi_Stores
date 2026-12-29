'use client'

import { useId, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, createFormatters, formatNumber, type Formatters } from '@jeffi/i18n'
import { DonutSplit, RankedBars } from '@/components/admin/dashboard/Charts'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { rsCompact } from '@/components/admin/dashboard/Primitives'
import { signOf } from '@/components/admin/kit/format'
import { labelAt, labelStep, PHONE_LABEL, usePhoneWidth } from '@/components/admin/kit/chart-size'
import { InnerCards, useOwnCard } from '@/components/admin/kit/own-card'

export type DonutSegment = { label: string; value: number; color: string }
export type RankedItem = { name: string; value: number; sub?: string }
export type PoTrendPoint = { month: string; value: number }
export type MovementPoint = { day: string; in: number; out: number }

function monthLabel(f: Formatters, m: string, full = false): string {
  const [y, mm] = m.split('-')
  const d = new Date(Date.UTC(Number(y), Number(mm) - 1, 1))
  if (isNaN(d.getTime())) return m
  return f.date(d, { month: 'short', year: full ? 'numeric' : undefined, timeZone: 'UTC' })
}

function dayLabel(f: Formatters, d: string, full = false): string {
  const dt = new Date(`${d}T00:00:00Z`)
  if (isNaN(dt.getTime())) return d
  return f.date(dt, {
    day: 'numeric',
    month: 'short',
    year: full ? 'numeric' : undefined,
    timeZone: 'UTC',
  })
}

const unitsFmt = (v: number) => formatNumber(Math.round(v))

function ChartCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const { attrs, note, titleIcon } = useOwnCard()
  return (
    <div {...attrs} className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 mb-3">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">
          {titleIcon}
          {title}
          {note}
        </h3>
        {hint && <span className="text-xs text-foreground-muted">{hint}</span>}
      </div>
      <InnerCards>{children}</InnerCards>
    </div>
  )
}

const VIEW_W = 560
const VIEW_H = 150
const PAD = { top: 10, right: 10, bottom: 20, left: 40 }

type Line = { key: string; label: string; color: string; points: number[] }

// Hand-rolled single-line SVG trend in the RevenueTrendChart house style (no chart library).
function TrendLines({
  months,
  lines,
  ariaLabel,
  labelOf,
  fmt,
  tickFmt = fmt,
}: {
  months: string[]
  lines: Line[]
  ariaLabel: string
  labelOf?: (k: string, full?: boolean) => string
  fmt: (v: number) => string
  tickFmt?: (v: number) => string
}) {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const label = labelOf ?? ((k: string, full?: boolean) => monthLabel(f, k, full))
  const uid = useId()
  const [hover, setHover] = useState<number | null>(null)
  const [box, phoneW] = usePhoneWidth()
  const active = lines.filter(l => l.points.some(p => p !== 0))
  if (!months.length || !active.length) {
    return <p className="text-xs text-foreground-muted py-8 text-center">{t('inventory.charts.noData')}</p>
  }

  const flat = active.flatMap(l => l.points)
  const maxY = Math.max(1, ...flat)
  const minY = Math.min(0, ...flat)
  const span = maxY - minY || 1
  // Phones draw at the box's width with 11 px labels; from md up the fixed viewBox scales as before.
  const W = phoneW ?? VIEW_W
  const pad = phoneW ? { ...PAD, left: 44 } : PAD
  const fs = phoneW ? PHONE_LABEL : 9
  const plotW = W - pad.left - pad.right
  const plotH = VIEW_H - pad.top - pad.bottom
  const x = (i: number) => pad.left + (months.length <= 1 ? plotW / 2 : (i / (months.length - 1)) * plotW)
  const y = (v: number) => pad.top + plotH - ((v - minY) / span) * plotH
  const yTicks = [maxY, minY + span / 2, minY]
  const names = months.map(m => label(m))
  const xStep = labelStep(months.length, plotW / Math.max(1, months.length - 1), Math.max(0, ...names.map(n => n.length)), fs)

  return (
    <div ref={box} dir="ltr" className="w-full">
      <div className="relative" style={{ aspectRatio: `${W} / ${VIEW_H}` }}>
        <svg
          viewBox={`0 0 ${W} ${VIEW_H}`}
          className="w-full h-full"
          preserveAspectRatio="none"
          role="img"
          aria-label={ariaLabel}
        >
          {yTicks.map((tick, i) => (
            <g key={`y${uid}${i}`}>
              <line
                x1={pad.left}
                x2={W - pad.right}
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-border-default"
                strokeWidth={1}
                strokeDasharray={i === yTicks.length - 1 ? undefined : '3 3'}
              />
              <text x={pad.left - 4} y={y(tick) + Math.round(fs / 3)} textAnchor="end" className="fill-foreground-muted" fontSize={fs}>
                {tickFmt(tick)}
              </text>
            </g>
          ))}

          {months.map(
            (m, i) =>
              (months.length - 1 - i) % xStep === 0 && (
                <text
                  key={`x${uid}${m}`}
                  {...labelAt(i, months.length, x(i), W)}
                  y={VIEW_H - 6}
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
              y1={pad.top}
              y2={pad.top + plotH}
              className="stroke-border-default"
              strokeWidth={1}
            />
          )}

          {active.map(l => (
            <g key={l.key}>
              <polyline
                fill="none"
                stroke={l.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={l.points.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
              />
              {l.points.map((v, i) => (
                <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 3.5 : 2} fill={l.color} />
              ))}
            </g>
          ))}

          {months.map((m, i) => (
            <rect
              key={`h${uid}${m}`}
              x={x(i) - plotW / (2 * Math.max(1, months.length - 1 || 1))}
              y={pad.top}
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
            className="absolute z-10 text-[11px] rounded-lg px-2.5 py-2 shadow-lg pointer-events-none bg-surface-elevated ring-1 ring-border-default"
            style={{ left: `${(x(hover) / W) * 100}%`, top: 0, transform: `translateX(-${(x(hover) / W) * 100}%)` }}
          >
            <div className="font-semibold mb-1 text-foreground whitespace-nowrap">{label(months[hover], true)}</div>
            {active.map(l => (
              <div key={l.key} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: l.color }} />
                <span className="text-foreground-muted">{l.label}</span>
                <span className="ms-auto font-semibold tabular-nums text-foreground">{fmt(l.points[hover])}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2">
        {active.map(l => (
          <div key={l.key} className="flex items-center gap-1.5 text-xs text-foreground-secondary">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: l.color }} />
            {l.label}
          </div>
        ))}
      </div>
    </div>
  )
}

const PO_VALUE = 'rgb(59 130 246)'

export function StockValueDonutCard({ segments, total }: { segments: DonutSegment[]; total: string }) {
  const t = useTranslations('admin.commerce')
  return (
    <ChartCard title={t('inventory.charts.stockByCategory')} hint={t('inventory.charts.atCost')}>
      <DonutSplit segments={segments} centerValue={total} centerLabel={t('inventory.charts.totalStockValue')} />
    </ChartCard>
  )
}

export function TopStockValueCard({ items }: { items: RankedItem[] }) {
  const t = useTranslations('admin.commerce')
  return (
    <ChartCard title={t('inventory.charts.topSkus')} hint={t('inventory.charts.atCostHighest')}>
      <RankedBars items={items} barClass="bg-accent-500" />
    </ChartCard>
  )
}

export function LowStockWatchlistCard({ items }: { items: RankedItem[] }) {
  const t = useTranslations('admin.commerce')
  return (
    <ChartCard title={t('inventory.charts.lowStock')} hint={t('inventory.charts.lowestFirst')}>
      <RankedBars items={items} unit={t('inventory.charts.inStockUnit')} barClass="bg-amber-500/70" />
    </ChartCard>
  )
}

export function PoValueTrendCard({ data }: { data: PoTrendPoint[] }) {
  const t = useTranslations('admin.commerce')
  const months = data.map(d => d.month)
  const lines: Line[] = [{ key: 'po', label: t('inventory.charts.poValue'), color: PO_VALUE, points: data.map(d => d.value) }]
  const currency = useStoreConfig().region?.currency || DEFAULT_CURRENCY
  const money = (v: number) => rsCompact(v, currency)
  return (
    <ChartCard title={t('inventory.charts.poTrend')} hint={t('inventory.charts.byOrderMonth')}>
      <TrendLines
        months={months}
        lines={lines}
        ariaLabel={t('inventory.charts.poAria')}
        fmt={money}
        tickFmt={v => money(v).replace(signOf(currency).trim(), '').trim()}
      />
    </ChartCard>
  )
}

export function MovementTrendCard({ data, hint }: { data: MovementPoint[]; hint?: string }) {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const lines: Line[] = [
    { key: 'in', label: t('inventory.charts.unitsIn'), color: 'rgb(16 185 129)', points: data.map(d => d.in) },
    { key: 'out', label: t('inventory.charts.unitsOut'), color: 'rgb(239 68 68)', points: data.map(d => d.out) },
  ]
  return (
    <ChartCard title={t('inventory.charts.movements')} hint={hint}>
      <TrendLines
        months={data.map(d => d.day)}
        lines={lines}
        ariaLabel={t('inventory.charts.movementsAria')}
        labelOf={(k, full) => dayLabel(f, k, full)}
        fmt={unitsFmt}
      />
    </ChartCard>
  )
}
