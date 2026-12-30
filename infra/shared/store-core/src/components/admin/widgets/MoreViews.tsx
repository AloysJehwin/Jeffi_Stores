'use client'

import { useState, type PointerEvent } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { SERIES_COLORS, colorOf } from '@/lib/dashboards/format'
import type { WidgetConfig, WidgetResult } from '@/lib/dashboards/types'
import { alertColor } from './card-look'
import { LimitNote } from './CardParts'
import { INDIA_TILES, tileOf } from './india-tiles'
import { useWidgetText } from './stores'
import { useSeriesName, useValueText } from './value-text'
import { DimView } from './WidgetViews'

// The gauge, the week's heat map, the map of states and the small charts. On phones the heat map and the map are read
// by tapping (or sliding a finger over them): a line under them says what the finger is on, at first the largest.

/** One hue over the card's own surface: faint for little, full for much (light and dark alike). */
const strength = (share: number) => 0.18 + Math.min(1, Math.max(0, share)) * 0.82

/** The scale of a heat map or map: five steps from little to much, and what much is. */
function Scale({ color, top }: { color: string; top: string }) {
  const k = useTranslations('admin.adjust.cardKit')
  return (
    <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-foreground-muted max-md:text-[11px]">
      <span className="me-0.5">{k('less')}</span>
      {[0, 0.25, 0.5, 0.75, 1].map((step) => (
        <span key={step} aria-hidden className="h-2 w-3 rounded-[2px]" style={{ background: color, opacity: strength(step) }} />
      ))}
      <span className="ms-0.5">
        {k('more')} · {top}
      </span>
    </div>
  )
}

export function GaugeView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const s = result.series[0]
  const target = cfg.target ?? 0
  const share = target > 0 && s.total != null ? s.total / target : null
  const color = alertColor(cfg.alerts, s.total) ?? colorOf(cfg.color, 0)
  const fill = Math.min(100, Math.max(0, (share ?? 0) * 100))
  const arc = 'M10 60 A50 50 0 0 1 110 60'
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 120 66" className="w-full max-w-56" role="img" aria-label={`${valueText(s.total, s.format, cfg.num)}${share != null ? ` · ${Math.round(share * 100)}%` : ''}`}>
        <path d={arc} fill="none" className="stroke-surface-secondary" strokeWidth={10} strokeLinecap="round" pathLength={100} />
        {fill > 0 && <path d={arc} fill="none" stroke={color} strokeWidth={10} strokeLinecap="round" pathLength={100} strokeDasharray={`${fill} 100`} />}
        <text x="60" y="54" textAnchor="middle" className="fill-foreground text-[15px] font-bold">
          {valueText(s.total, s.format, { short: true, ...cfg.num })}
        </text>
      </svg>
      <LimitNote rules={cfg.alerts} value={s.total} format={s.format} num={cfg.num} />
      <p className="mt-1 text-center text-xs text-foreground-muted">
        {target > 0 ? t('ofTarget', { pct: Math.round((share ?? 0) * 100), target: valueText(target, s.format, cfg.num) }) : t('noTarget')}
      </p>
    </div>
  )
}

/** Hours a block holds on a phone, where the value adds up: eight columns a finger can tap. */
const BLOCK = 3
const hh = (h: number) => String(h).padStart(2, '0')
/** A weekday's short name in the page's language (1 = Monday; 1 January 2024 was one). */
export const shortDay = (locale: string, d: number) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, d)))

/** The square a finger is on: the element under it with `data-at`, its key. */
function useFinger() {
  const [at, setAt] = useState<string | null>(null)
  const read = (e: PointerEvent<HTMLElement>) => {
    const el = document.elementFromPoint?.(e.clientX, e.clientY) ?? (e.target as Element)
    const key = el?.closest?.('[data-at]')?.getAttribute('data-at')
    if (key) setAt(key)
  }
  return { at, on: { onPointerDown: read, onPointerMove: (e: PointerEvent<HTMLElement>) => e.buttons > 0 && read(e) } }
}

/** What a finger is on, or at first the largest: a line of words under the picture. */
function Reading({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p role="status" className="mt-2 break-words text-sm text-foreground md:hidden">
      {text}
    </p>
  )
}

/** Days down, hours across: when in the week the value falls. Phones: hours in blocks of three where the value adds up. */
export function HeatView({ cfg, result, adds }: { cfg: WidgetConfig; result: WidgetResult; adds?: boolean }) {
  const { t } = useWidgetText()
  const k = useTranslations('admin.adjust.cardKit')
  const valueText = useValueText()
  const locale = useLocale()
  const phone = useIsMobile()
  const finger = useFinger()
  const s = result.series[0]
  const color = cfg.color ? colorOf(cfg.color, 0) : SERIES_COLORS[0]
  const hourly = new Map(result.labels.map((key, i) => [key, s?.values[i] ?? null]))
  const step = phone && adds ? BLOCK : 1
  const cols = Array.from({ length: 24 / step }, (_, c) => c)
  const cell = (d: number, c: number) => {
    let sum: number | null = null
    for (let h = c * step; h < (c + 1) * step; h++) {
      const v = hourly.get(`${d}-${h}`)
      if (v != null) sum = (sum ?? 0) + v
    }
    return sum
  }
  const days = [1, 2, 3, 4, 5, 6, 7]
  const cells = days.flatMap((d) => cols.map((c) => ({ d, c, v: cell(d, c) })))
  const max = Math.max(0, ...cells.map((x) => x.v ?? 0))
  if (!s || !max) return <p className="py-8 text-center text-xs text-foreground-muted">{t('noData')}</p>
  const when = (d: number, c: number) => `${t(`weekdays.${d}`)} ${step === 1 ? `${hh(c)}:00` : `${hh(c * step)}–${hh((c + 1) * step)}`}`
  const top = cells.reduce((b, x) => ((x.v ?? 0) > (b.v ?? 0) ? x : b))
  const on = finger.at ? cells.find((x) => `${x.d}-${x.c}` === finger.at) : undefined
  const reading = on ? `${when(on.d, on.c)} · ${valueText(on.v, s.format, cfg.num)}` : k('most', { name: when(top.d, top.c), value: valueText(top.v, s.format, cfg.num) })
  return (
    <div className="min-w-0">
      <div className="grid touch-pan-y gap-[2px]" style={{ gridTemplateColumns: `auto repeat(${cols.length}, minmax(0, 1fr))` }} {...finger.on}>
        {days.map((d) => (
          <div key={d} className="contents">
            <span className="pe-1.5 text-[10px] leading-none text-foreground-muted self-center max-md:text-[11px]">{phone ? shortDay(locale, d) : t(`weekdays.${d}`)}</span>
            {cols.map((c) => {
              const v = cell(d, c)
              const text = `${when(d, c)} · ${valueText(v, s.format, cfg.num)}`
              const mine = on?.d === d && on.c === c
              return (
                <span
                  key={c}
                  data-at={`${d}-${c}`}
                  title={text}
                  aria-label={text}
                  className={`min-h-2 rounded-[2px] bg-surface-secondary ${step > 1 ? 'h-7' : 'aspect-square'} ${mine ? 'ring-2 ring-foreground ring-offset-1 ring-offset-surface-elevated' : ''}`}
                  style={v ? { background: color, opacity: strength(v / max) } : undefined}
                />
              )
            })}
          </div>
        ))}
        <span />
        {cols.map((c) => (
          <span key={c} className="text-center text-[9px] leading-4 text-foreground-muted max-md:text-[11px]">
            {step > 1 || c % 6 === 0 ? hh(c * step) : ''}
          </span>
        ))}
      </div>
      <Scale color={color} top={valueText(max, s.format, { short: true })} />
      <Reading text={phone ? reading : null} />
    </div>
  )
}

/** States as squares in their places, stronger where the value is larger; abroad, or without places, ranked bars. */
export function MapView({ cfg, result, dimLabel }: { cfg: WidgetConfig; result: WidgetResult; dimLabel?: string }) {
  const india = useStoreIsIndia()
  const { t } = useWidgetText()
  const k = useTranslations('admin.adjust.cardKit')
  const valueText = useValueText()
  const phone = useIsMobile()
  const finger = useFinger()
  const s = result.series[0]
  const placed = new Map<string, number>()
  const off: string[] = []
  result.labels.forEach((key, i) => {
    const tile = tileOf(key)
    const v = s?.values[i] ?? 0
    if (tile) placed.set(tile.code, (placed.get(tile.code) ?? 0) + v)
    else if (v) off.push(result.names?.[key] ?? key)
  })
  if (!india || !s || placed.size === 0 || placed.size < off.length) return <DimView cfg={{ ...cfg, type: 'hbar' }} result={result} dimLabel={dimLabel} />
  const color = cfg.color ? colorOf(cfg.color, 0) : SERIES_COLORS[0]
  const max = Math.max(...placed.values(), 0)
  const said = (code: string) => {
    const tile = INDIA_TILES.find((x) => x.code === code)
    return tile ? `${tile.name} · ${valueText(placed.get(code) ?? 0, s.format, cfg.num)}` : null
  }
  const top = [...placed.entries()].reduce<[string, number] | null>((b, e) => (!b || e[1] > b[1] ? e : b), null)
  const reading = finger.at ? said(finger.at) : top && top[1] > 0 ? k('most', { name: INDIA_TILES.find((x) => x.code === top[0])?.name ?? top[0], value: valueText(top[1], s.format, cfg.num) }) : null
  return (
    <div className="min-w-0">
      <div className="mx-auto grid max-w-80 touch-pan-y grid-cols-8 gap-[2px]" {...finger.on}>
        {INDIA_TILES.map((tile) => {
          const v = placed.get(tile.code) ?? 0
          const text = `${tile.name}: ${valueText(v, s.format, cfg.num)}`
          const strong = max > 0 && v / max > 0.55
          return (
            <span
              key={tile.code}
              data-at={tile.code}
              title={text}
              aria-label={text}
              className={`relative flex aspect-square items-center justify-center rounded-[4px] bg-surface-secondary text-[9px] font-medium max-md:text-[11px] ${finger.at === tile.code ? 'ring-2 ring-foreground ring-offset-1 ring-offset-surface-elevated' : ''}`}
              style={{ gridRow: tile.r + 1, gridColumn: tile.c + 1 }}
            >
              {v > 0 && <span aria-hidden className="absolute inset-0 rounded-[4px]" style={{ background: color, opacity: strength(v / max) }} />}
              <span aria-hidden className={`relative ${strong ? 'text-white' : v ? 'text-foreground' : 'text-foreground-muted'}`}>
                {tile.code}
              </span>
            </span>
          )
        })}
      </div>
      <Scale color={color} top={valueText(max, s.format, { short: true })} />
      <Reading text={phone ? reading : null} />
      {off.length > 0 && <p className="mt-1 text-[10px] text-foreground-muted max-md:text-[11px]">{k('offMap', { names: off.slice(0, 4).join(', ') + (off.length > 4 ? ' …' : '') })}</p>}
      {result.labels.length === 0 && <p className="text-xs text-foreground-muted">{t('noData')}</p>}
    </div>
  )
}

/** One small chart per value (or per group of a split), on one shared scale so they compare. */
export function MultiView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const { t } = useWidgetText()
  const name = useSeriesName()
  const valueText = useValueText()
  const list = result.series.filter((s) => s.values.length > 0)
  if (!list.length) return <p className="py-8 text-center text-xs text-foreground-muted">{t('noData')}</p>
  const max = Math.max(0, ...list.flatMap((s) => s.values.map((v) => v ?? 0))) || 1
  const color = cfg.color ? colorOf(cfg.color, 0) : SERIES_COLORS[0]
  const W = 120
  const H = 36
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {list.map((s) => {
        const n = s.values.length
        const pts = s.values.map((v, i) => `${n > 1 ? ((i / (n - 1)) * W).toFixed(1) : 0},${(H - 2 - ((v ?? 0) / max) * (H - 6)).toFixed(1)}`)
        return (
          <div key={s.key} className="min-w-0">
            <p className="break-words text-xs text-foreground-muted">
              {name(s)}
            </p>
            <p className="text-sm font-semibold text-foreground">{valueText(s.total, s.format, { short: true, ...cfg.num })}</p>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 h-9 w-full" aria-hidden>
              <line x1="0" x2={W} y1={H - 2} y2={H - 2} className="stroke-border-default" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg>
          </div>
        )
      })}
    </div>
  )
}
