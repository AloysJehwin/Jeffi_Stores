'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { ActivityDay } from '../../../lib/dashboard/activity-types'
import { dotFill, fmtLong, fmtMonth, GRID_LINE, LEVEL_SHADES, acc, NEUTRAL_FILL, TIP_CLASS, weekdayName } from './viz'

export interface DotCalendarProps {
  days: ActivityDay[]
  className?: string
}

const CELL = 10
// Largest a cell grows on screen: a short period stays a compact grid instead of filling the card.
const MAX_CELL_PX = 22
// Month view: a week per row, cells wider than tall so the grid spreads across the card.
const MONTH_WEEKS = 7
const MONTH_CELL_W = 14
const MONTH_SCALE = 2.6
const GUTTER_PX = 30

/** "Less ○○○○ More" legend shared with the 3D chart. */
export function ActivityLegend({ className = '' }: { className?: string }) {
  const t = useTranslations('admin.kit')
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] text-foreground-muted ${className}`} aria-hidden="true">
      {t('dashboard.calendar.less')}
      <svg width={LEVEL_SHADES.length * 11 + 11} height="10">
        <circle cx="5" cy="5" r="4" fill={NEUTRAL_FILL} stroke={GRID_LINE} strokeWidth=".5" />
        {LEVEL_SHADES.map((s, i) => (
          <circle key={s} cx={16 + i * 11} cy="5" r="4" fill={acc(s)} />
        ))}
      </svg>
      {t('dashboard.calendar.more')}
    </span>
  )
}

/** Grid of dots shaded by shipped count: up to seven weeks reads as a month (a week per row), longer runs weeks left to right. Hover shows the day. */
export function DotCalendar({ days, className = '' }: DotCalendarProps) {
  const t = useTranslations('admin.kit')
  const locale = useLocale()
  const [hot, setHot] = useState<number | null>(null)
  const weeks = Math.ceil(days.length / 7)
  if (!days.length) return <p className="py-6 text-center text-xs text-foreground-muted">{t('dashboard.calendar.empty')}</p>
  const max = Math.max(1, ...days.map(d => d.shipped))
  const months: { w: number; label: string }[] = []
  for (let w = 0; w < weeks; w++) {
    const d = days[w * 7]
    if (!d) continue
    const m = fmtMonth(d.date, locale)
    if (!months.length || months[months.length - 1].label !== m) months.push({ w, label: m })
  }
  const month = weeks <= MONTH_WEEKS
  const cols = month ? 7 : weeks
  const rows = month ? weeks : 7
  const cw = month ? MONTH_CELL_W : CELL
  const at = (i: number) => (month ? { c: i % 7, r: Math.floor(i / 7) } : { c: Math.floor(i / 7), r: i % 7 })
  const hotDay = hot != null ? days[hot] : null
  const h = hot != null ? at(hot) : { c: 0, r: 0 }
  const grid = (
    <div className="relative min-w-0 flex-1" onPointerLeave={() => setHot(null)}>
      <svg viewBox={`0 0 ${cols * cw} ${rows * CELL}`} className="block h-auto w-full" role="img" aria-label={t('dashboard.calendar.label', { weeks })}>
        {days.map((d, i) => {
          const { c, r } = at(i)
          return (
            <circle
              key={d.date}
              data-dot={i}
              data-level={d.shipped > 0 ? 1 : 0}
              cx={c * cw + cw / 2}
              cy={r * CELL + CELL / 2}
              r={hot === i ? CELL * 0.46 : CELL * 0.36}
              fill={dotFill(d.shipped, max)}
              stroke={d.shipped > 0 ? undefined : GRID_LINE}
              strokeWidth={d.shipped > 0 ? 0 : 0.4}
              onPointerEnter={() => setHot(i)}
              style={{ transition: 'r 150ms' }}
            />
          )
        })}
      </svg>
      {hotDay && (
        <div role="tooltip" className={TIP_CLASS} style={{ left: `${((h.c + 0.5) / cols) * 100}%`, top: `${(h.r / rows) * 100}%`, transform: `translate(${h.c > cols * 0.6 ? '-110%' : '10%'}, -110%)` }}>
          <div className="opacity-70">{fmtLong(hotDay.date, locale)}</div>
          <div className="font-semibold tabular-nums">{t('dashboard.calendar.shipped', { count: hotDay.shipped })}</div>
        </div>
      )}
    </div>
  )
  return (
    <div dir="ltr" className={className}>
      {month ? (
        <div className="w-full" style={{ maxWidth: GUTTER_PX + 7 * MONTH_CELL_W * MONTH_SCALE }}>
          <div className="mb-1 flex text-[10px] text-foreground-muted" style={{ paddingLeft: GUTTER_PX }} aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => (
              <span key={i} className="flex-1 text-center">
                {weekdayName(i, locale, 'narrow')}
              </span>
            ))}
          </div>
          <div className="flex">
            <div className="relative shrink-0 text-[10px] text-foreground-muted" style={{ width: GUTTER_PX }} aria-hidden="true">
              {months.map(m => (
                <span key={`${m.w}-${m.label}`} className="absolute start-0 -translate-y-1/2" style={{ top: `${((m.w + 0.5) / weeks) * 100}%` }}>
                  {m.label}
                </span>
              ))}
            </div>
            {grid}
          </div>
        </div>
      ) : (
        <div className="w-full" style={{ maxWidth: weeks * MAX_CELL_PX }}>
          <div className="relative mb-1 h-3 text-[10px] text-foreground-muted" aria-hidden="true">
            {months.map(m => (
              <span key={`${m.w}-${m.label}`} className="absolute" style={{ left: `${(m.w / weeks) * 100}%` }}>
                {m.label}
              </span>
            ))}
          </div>
          {grid}
        </div>
      )}
      <div className={`mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-foreground-muted ${month ? 'justify-end' : 'justify-between'}`}>
        {!month && <span>{t('dashboard.calendar.order')}</span>}
        <ActivityLegend />
      </div>
    </div>
  )
}
