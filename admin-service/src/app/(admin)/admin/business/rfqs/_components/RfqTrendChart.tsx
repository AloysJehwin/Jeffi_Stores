'use client'

import { useLocale, useTranslations } from 'next-intl'
import { formatDate } from '@jeffi/i18n'
import { ChartCard } from '@/components/admin/kit/charts'
import { labelStep, PHONE_LABEL, useBoxWidth } from '@/components/admin/kit/chart-size'

export interface RfqTrendPoint {
  month: string
  count: number
}

const VIEW_W = 560
const VIEW_H = 140
const PAD = { top: 10, right: 8, bottom: 20, left: 28 }

function shortMonth(m: string, locale: string): string {
  if (!m) return ''
  const [y, mm] = m.split('-')
  const d = new Date(Date.UTC(Number(y), Number(mm) - 1, 1))
  return formatDate(d, locale, { month: 'short' }, 'UTC')
}

export default function RfqTrendChart({ data }: { data: RfqTrendPoint[] }) {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const [box, boxW] = useBoxWidth()
  const points = data.filter(Boolean)
  const hasData = points.length > 0 && points.some(p => p.count > 0)

  const maxY = Math.max(1, ...points.map(p => p.count))
  // Drawn at the box's size (160 px high, h-40) with 11 px labels; until it is measured the fixed viewBox stretches.
  const W = boxW ?? VIEW_W
  const H = boxW ? 160 : VIEW_H
  const fs = boxW ? PHONE_LABEL : 9
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom

  const slot = points.length > 0 ? plotW / points.length : plotW
  const barW = Math.max(6, Math.min(28, slot * 0.6))
  const xCenter = (i: number) => PAD.left + slot * i + slot / 2
  const y = (v: number) => PAD.top + plotH - (v / maxY) * plotH
  const yTicks = [0, Math.ceil(maxY / 2), maxY]
  const names = points.map(p => shortMonth(p.month, locale))
  const xStep = labelStep(points.length, slot, Math.max(0, ...names.map(n => n.length)), fs)

  return (
    <ChartCard title={t('business.rfqs.trend.title')} hint={t('business.rfqs.trend.hint')}>
      {!hasData ? (
        <div className="flex h-40 items-center justify-center text-sm text-foreground-muted">{t('business.rfqs.trend.empty')}</div>
      ) : (
        <div ref={box} dir="ltr">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-40 w-full"
            preserveAspectRatio="none"
            role="img"
            aria-label={t('business.rfqs.trend.aria')}
          >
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
                  {tick}
                </text>
              </g>
            ))}

            {points.map((p, i) => (
              <rect
                key={p.month}
                x={xCenter(i) - barW / 2}
                y={y(p.count)}
                width={barW}
                height={PAD.top + plotH - y(p.count)}
                rx={2}
                className="fill-accent-500"
              >
                {/* One text: React leaves a title of several pieces empty on the server. */}
                <title>{`${shortMonth(p.month, locale)} ${p.month.split('-')[0]}: ${p.count}`}</title>
              </rect>
            ))}

            {points.map(
              (p, i) =>
                (points.length - 1 - i) % xStep === 0 && (
                  <text
                    key={p.month}
                    x={xCenter(i)}
                    y={H - 6}
                    textAnchor="middle"
                    className="fill-foreground-muted"
                    fontSize={fs}
                  >
                    {names[i]}
                  </text>
                )
            )}
          </svg>
        </div>
      )}
    </ChartCard>
  )
}
