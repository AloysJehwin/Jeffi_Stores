'use client'

import { useTranslations } from 'next-intl'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { SERIES_COLORS, colorOf } from '@/lib/dashboards/format'
import type { WidgetConfig, WidgetResult } from '@/lib/dashboards/types'
import { alertColor } from './card-look'
import { INDIA_TILES, tileOf } from './india-tiles'
import { useWidgetText } from './stores'
import { useSeriesName, useValueText } from './value-text'
import { DimView } from './WidgetViews'

// The gauge, the week's heat map, the map of states and the small charts.

/** One hue over the card's own surface: faint for little, full for much (light and dark alike). */
const strength = (share: number) => 0.18 + Math.min(1, Math.max(0, share)) * 0.82

/** The scale of a heat map or map: five steps from little to much, and what much is. */
function Scale({ color, top }: { color: string; top: string }) {
  const k = useTranslations('admin.adjust.cardKit')
  return (
    <div className="mt-2 flex items-center justify-end gap-1 text-[10px] text-foreground-muted">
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
      <p className="mt-1 text-center text-xs text-foreground-muted">
        {target > 0 ? t('ofTarget', { pct: Math.round((share ?? 0) * 100), target: valueText(target, s.format, cfg.num) }) : t('noTarget')}
      </p>
    </div>
  )
}

/** Days down, hours across: when in the week the value falls. */
export function HeatView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const s = result.series[0]
  const color = cfg.color ? colorOf(cfg.color, 0) : SERIES_COLORS[0]
  const at = new Map(result.labels.map((key, i) => [key, s?.values[i] ?? null]))
  const max = Math.max(0, ...[...at.values()].map((v) => v ?? 0))
  if (!s || !max) return <p className="py-8 text-center text-xs text-foreground-muted">{t('noData')}</p>
  const hours = Array.from({ length: 24 }, (_, h) => h)
  return (
    <div className="min-w-0">
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: 'auto repeat(24, minmax(0, 1fr))' }}>
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <div key={d} className="contents">
            <span className="pe-1.5 text-[10px] leading-none text-foreground-muted self-center">{t(`weekdays.${d}`)}</span>
            {hours.map((h) => {
              const v = at.get(`${d}-${h}`) ?? null
              const text = `${t(`weekdays.${d}`)} ${String(h).padStart(2, '0')}:00 · ${valueText(v, s.format, cfg.num)}`
              return <span key={h} title={text} aria-label={text} className="aspect-square min-h-2 rounded-[2px] bg-surface-secondary" style={v ? { background: color, opacity: strength(v / max) } : undefined} />
            })}
          </div>
        ))}
        <span />
        {hours.map((h) => (
          <span key={h} className="text-center text-[9px] leading-4 text-foreground-muted">
            {h % 6 === 0 ? String(h).padStart(2, '0') : ''}
          </span>
        ))}
      </div>
      <Scale color={color} top={valueText(max, s.format, { short: true })} />
    </div>
  )
}

/** States as squares in their places, stronger where the value is larger; abroad, or without places, ranked bars. */
export function MapView({ cfg, result, dimLabel }: { cfg: WidgetConfig; result: WidgetResult; dimLabel?: string }) {
  const india = useStoreIsIndia()
  const { t } = useWidgetText()
  const k = useTranslations('admin.adjust.cardKit')
  const valueText = useValueText()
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
  return (
    <div className="min-w-0">
      <div className="mx-auto grid max-w-80 grid-cols-8 gap-[2px]">
        {INDIA_TILES.map((tile) => {
          const v = placed.get(tile.code) ?? 0
          const text = `${tile.name}: ${valueText(v, s.format, cfg.num)}`
          const strong = max > 0 && v / max > 0.55
          return (
            <span
              key={tile.code}
              title={text}
              aria-label={text}
              className="relative flex aspect-square items-center justify-center rounded-[4px] bg-surface-secondary text-[9px] font-medium"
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
      {off.length > 0 && <p className="mt-1 text-[10px] text-foreground-muted">{k('offMap', { names: off.slice(0, 4).join(', ') + (off.length > 4 ? ' …' : '') })}</p>}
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
            <p className="truncate text-xs text-foreground-muted" title={name(s)}>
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
