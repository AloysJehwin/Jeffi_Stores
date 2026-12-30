'use client'

import { useId } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react'
import { formatList } from '@jeffi/i18n'
import { changeStr } from '@/components/admin/kit/format'
import { colorOf, seriesDelta } from '@/lib/dashboards/format'
import type { AlertRule, CatalogMeta, Format, NumberLook, ResultSeries, WidgetConfig } from '@/lib/dashboards/types'
import { TONE_COLOR, hitRule } from './card-look'
import { useWidgetResult, type WidgetContext } from './query'
import { useCatalog, useWidgetText } from './stores'
import { useSeriesName, useValueText } from './value-text'

// What a KPI card may carry under its value: a small line, a goal, further values, the limit it is past.

/** The limit a value is past, in words beside its colour: never colour alone. */
export function LimitNote({ rules, value, format, num }: { rules?: AlertRule[]; value: number | null | undefined; format: Format; num?: NumberLook }) {
  // i18n-keys: admin.adjust.cardKit.limit.*
  const k = useTranslations('admin.adjust.cardKit.limit')
  const valueText = useValueText()
  const hit = hitRule(rules, value)
  if (!hit) return null
  return (
    <p data-part="limit" className="mt-1 flex items-start gap-1 break-words text-xs text-foreground-secondary">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" style={{ color: TONE_COLOR[hit.tone] }} aria-hidden />
      {k(hit.op === 'lt' ? 'below' : 'above', { limit: valueText(hit.value, format, num) })}
    </p>
  )
}

/** The page's filters a catalogue card doesn't follow, by name: those no card can, and those its data has no field for. */
export function notFollowed(cfg: WidgetConfig, ctx: WidgetContext, catalog: CatalogMeta | null | undefined, dimName: (label: string) => string): string[] {
  if (cfg.builtin || !cfg.series?.length) return []
  const out = [...(ctx.unfiltered ?? [])]
  if (catalog) {
    const cubes = cfg.series.map((s) => catalog.cubes.find((c) => c.id === catalog.measures.find((m) => m.id === s.measure)?.cube))
    for (const f of ctx.filters ?? []) {
      if (cubes.every((c) => c?.dims.some((d) => d.id === f.dim) && (!f.cube || f.cube === c.id))) continue
      const meta = catalog.cubes.flatMap((c) => c.dims).find((d) => d.id === f.dim)
      out.push(meta ? dimName(meta.label) : f.dim)
    }
  }
  return [...new Set(out)]
}

/** The page's filters a catalogue card doesn't follow, in words; null when it follows them all. */
export function useNotFollowed(cfg: WidgetConfig, ctx: WidgetContext): string | null {
  const { t, dim } = useWidgetText()
  const { catalog } = useCatalog()
  const locale = useLocale()
  const names = notFollowed(cfg, ctx, catalog, dim)
  return names.length ? t('unfiltered', { names: formatList(names, locale) }) : null
}

/** Under a catalogue card, and atop its filters: the page's filters it doesn't follow. */
export function NotFollowed({ text, className = 'mt-1.5 text-xs' }: { text: string | null; className?: string }) {
  return text ? <p data-part="unfiltered" className={`break-words text-foreground-muted ${className}`}>{text}</p> : null
}

/** The value over the card's dates, as wide as the card. */
export function SmallLine({ values, color, height = 28 }: { values: (number | null)[]; color?: string; height?: number }) {
  const id = useId().replace(/[^A-Za-z0-9]/g, '')
  const pts = values.map((v) => v ?? 0)
  if (pts.length < 2) return null
  const min = Math.min(...pts, 0)
  const span = Math.max(...pts) - min || 1
  const xy = pts.map((v, i) => `${((i / (pts.length - 1)) * 100).toFixed(2)} ${(2 + (height - 4) * (1 - (v - min) / span)).toFixed(2)}`)
  const line = `M${xy.join(' L')}`
  const stroke = color ?? 'rgb(var(--c-accent-500))'
  return (
    <svg aria-hidden data-part="line" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="mt-1.5 block w-full" style={{ height }}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={stroke} stopOpacity=".22" />
          <stop offset="1" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L100 ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function GoalBar({ s, target, color, num }: { s: ResultSeries; target: number; color?: string; num?: NumberLook }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const share = target > 0 && s.total != null ? s.total / target : 0
  const pct = Math.round(share * 100)
  return (
    <div data-part="goal" className="mt-1.5">
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, pct))}>
        <div className="h-full rounded-full bg-accent-500" style={{ width: `${Math.min(100, Math.max(0, share * 100))}%`, backgroundColor: color }} />
      </div>
      <p className="mt-0.5 text-xs text-foreground-muted">{t('ofTarget', { pct, target: valueText(target, s.format, num) })}</p>
    </div>
  )
}

/** Further values, one line each: name, value, change. */
export function MoreValues({ series, colors, num, delta = true }: { series: ResultSeries[]; colors?: (string | undefined)[]; num?: NumberLook; delta?: boolean }) {
  const name = useSeriesName()
  const valueText = useValueText()
  return (
    <ul data-part="more" className="mt-1.5 space-y-0.5 border-t border-border-default pt-1.5">
      {series.map((s, i) => {
        const d = delta ? seriesDelta(s) : null
        return (
          <li key={s.key} className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
            <span className="min-w-0 break-words text-foreground-muted">{name(s)}</span>
            <span className="inline-flex shrink-0 items-center gap-1 font-semibold tabular-nums text-foreground" style={colors?.[i] ? { color: colorOf(colors[i], i) } : undefined}>
              {valueText(s.total, s.format, num)}
              {d != null && <Arrow d={d} better={s.better} />}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Arrow({ d, better }: { d: number; better: 'up' | 'down' }) {
  const good = better === 'down' ? d < 0 : d > 0
  const Icon = d >= 0 ? TrendingUp : TrendingDown
  return (
    <span className={`inline-flex items-center gap-0.5 font-normal ${good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {changeStr(d * 100)}
    </span>
  )
}

/** A page's own KPI card: values from the catalog under the page's. */
export function BuiltinExtras({ cfg, ctx }: { cfg: WidgetConfig; ctx: WidgetContext }) {
  const own: WidgetConfig = { id: cfg.id, type: 'tile', w: 1, h: 1, series: cfg.extras, range: cfg.range, compare: cfg.compare, filters: cfg.filters, show: cfg.show, grain: cfg.grain }
  const { result, error } = useWidgetResult(own, ctx)
  const skipped = useNotFollowed(own, ctx)
  if (error) return <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{error}</p>
  if (!result) return <div className="mt-1.5 h-4 animate-pulse rounded bg-surface-secondary" />
  return (
    <>
      {cfg.show?.spark && <SmallLine values={result.series[0]?.values ?? []} color={cfg.color && colorOf(cfg.color, 0)} />}
      <MoreValues series={result.series} colors={cfg.extras?.map((s) => s.color)} num={cfg.num} delta={cfg.show?.delta !== false} />
      <NotFollowed text={skipped} />
    </>
  )
}
