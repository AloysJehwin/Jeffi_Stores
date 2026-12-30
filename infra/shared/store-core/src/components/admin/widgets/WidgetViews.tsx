'use client'

import { Fragment, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { currencySymbol } from '@jeffi/i18n'
import { CardSlotContext, cardProps, tintOf, useCardSlot } from '@/components/admin/kit/card-slot'
import { Kpi } from '@/components/admin/kit/core'
import { changeStr } from '@/components/admin/kit/format'
import { NoteMark, TitleIcon } from '@/components/admin/kit/own-card'
import { DonutSplit, RankedBars, TrendChart, formatBucket, type ChartPoint, type SeriesDef } from '@/components/admin/kit/charts'
import { PLATFORM_CURRENCY } from '@/hooks/usePlatformMoney'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { chartValue, colorOf, seriesColor, seriesDelta } from '@/lib/dashboards/format'
import type { Compare, ResultSeries, WidgetConfig, WidgetResult } from '@/lib/dashboards/types'
import { alertColor } from './card-look'
import { GoalBar, LimitNote, MoreValues, SmallLine } from './CardParts'
import { ColumnsChart, type ColSeries } from './ColumnsChart'
import { useWidgetText } from './stores'
import { useDeltaText, useSeriesName, useValueText } from './value-text'

// How each widget type draws a query result. Tiles are the kit's Kpi card; the rest sit in a WidgetCard.

const HEIGHT = { 1: 160, 2: 240, 3: 340 } as const
const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7']

export function WidgetCard({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  const slot = useCardSlot()
  const look = slot?.look
  return (
    <div {...cardProps(slot)} className="h-full min-w-0 bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5 flex flex-col" style={tintOf(look)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <h3 className="min-w-0 break-words text-sm font-semibold text-foreground">
          <TitleIcon look={look} />
          {look?.href ? (
            <Link href={look.href} className="hover:text-accent-500">
              {title}
            </Link>
          ) : (
            title
          )}
          {look?.note && <NoteMark text={look.note} />}
        </h3>
        <span className="flex items-center gap-2">
          {hint && !look?.hideSub && <span className="text-xs text-foreground-muted">{hint}</span>}
          {action}
        </span>
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Delta({ s, cfg }: { s: ResultSeries; cfg?: WidgetConfig }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const deltaText = useDeltaText()
  const d = seriesDelta(s)
  if (d == null || cfg?.show?.delta === false) return null
  const good = s.better === 'down' ? d < 0 : d > 0
  const vs = t('vsCompare', { value: valueText(s.compareTotal, s.format, cfg?.num) })
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-xs">
      <span className={`inline-flex items-center gap-1 ${good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`} title={vs}>
        {d >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
        {deltaText(s, cfg?.deltaAs, cfg?.num) ?? changeStr(d * 100)}
      </span>
      {/* A phone has no hover: what the change is against stands beside it. */}
      <span className="break-words text-foreground-muted md:hidden">{vs}</span>
    </span>
  )
}

/** `compare`: what the card's change is against, as its query asked. */
export function TileView({ cfg, result, compare, foot }: { cfg: WidgetConfig; result: WidgetResult; compare?: Compare; foot?: ReactNode }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const deltaText = useDeltaText()
  const k = useTranslations('admin.adjust.cardKit')
  const slot = useCardSlot()
  const [s, ...more] = result.series
  const color = alertColor(cfg.alerts, s.total) ?? slot?.look?.color
  const line = cfg.show?.spark && s.values.length > 1
  const limit = !!alertColor(cfg.alerts, s.total)
  const after = (line || limit || cfg.target !== undefined || more.length > 0 || !!foot) && (
    <>
      {limit && <LimitNote rules={cfg.alerts} value={s.total} format={s.format} num={cfg.num} />}
      {line && <SmallLine values={s.values} color={color} />}
      {cfg.target !== undefined && <GoalBar s={s} target={cfg.target} color={color} num={cfg.num} />}
      {more.length > 0 && <MoreValues series={more} colors={cfg.series?.slice(1).map((x) => x.color)} num={cfg.num} delta={cfg.show?.delta !== false} />}
      {foot}
    </>
  )
  return (
    <CardSlotContext.Provider value={{ id: slot?.id ?? cfg.id, look: { ...slot?.look, color, after } }}>
      <Kpi
        label={cfg.title ?? name(s)}
        value={valueText(s.total, s.format, cfg.num)}
        delta={seriesDelta(s)}
        deltaText={deltaText(s, cfg.deltaAs, cfg.num)}
        invert={s.better === 'down'}
        // The card says "vs previous" by itself; a change against last year says so.
        sub={cfg.sub ?? (compare === 'year' && seriesDelta(s) != null ? k('vsYear') : undefined)}
      />
    </CardSlotContext.Provider>
  )
}

const NUMBER_SIZE = { s: 'text-2xl', m: 'text-3xl', l: 'text-5xl' } as const

export function NumberView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  return (
    <div className="space-y-3">
      {result.series.map((s, i) => {
        const own = cfg.series?.[i]?.color
        const color = (i === 0 ? alertColor(cfg.alerts, s.total) : undefined) ?? (own ? colorOf(own, i) : cfg.color ? colorOf(cfg.color, 0) : undefined)
        return (
          <div key={s.key} className="min-w-0">
            {result.series.length > 1 && <p className="text-xs text-foreground-muted break-words">{name(s)}</p>}
            <p className={`${NUMBER_SIZE[cfg.size ?? 'm']} font-bold tabular-nums text-foreground [overflow-wrap:anywhere]`} style={color ? { color } : undefined}>
              {valueText(s.total, s.format, cfg.num)}
            </p>
            {i === 0 && <LimitNote rules={cfg.alerts} value={s.total} format={s.format} num={cfg.num} />}
            <Delta s={s} cfg={cfg} />
            {i === 0 && cfg.show?.spark && <SmallLine values={s.values} color={color} height={44} />}
            {i === 0 && cfg.target !== undefined && <GoalBar s={s} target={cfg.target} color={color} num={cfg.num} />}
          </div>
        )
      })}
    </div>
  )
}

export function ProgressView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const { t } = useWidgetText()
  const valueText = useValueText()
  const s = result.series[0]
  const target = cfg.target ?? 0
  const share = target > 0 && s.total != null ? s.total / target : null
  const alert = alertColor(cfg.alerts, s.total)
  return (
    <div>
      <p className="text-2xl font-bold tabular-nums text-foreground" style={alert ? { color: alert } : undefined}>{valueText(s.total, s.format, cfg.num)}</p>
      <LimitNote rules={cfg.alerts} value={s.total} format={s.format} num={cfg.num} />
      <div className="mt-3 h-2.5 rounded-full bg-surface-secondary overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, (share ?? 0) * 100))}%`, background: alert ?? colorOf(cfg.color, 0) }} />
      </div>
      <p className="mt-1.5 text-xs text-foreground-muted">
        {target > 0 ? t('ofTarget', { pct: Math.round((share ?? 0) * 100), target: valueText(target, s.format, cfg.num) }) : t('noTarget')}
      </p>
    </div>
  )
}

/** Each series as a step; the first is 100%. */
export function FunnelView({ cfg, result }: { cfg?: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const first = result.series[0]?.total ?? 0
  return (
    <div className="space-y-2.5">
      {result.series.map((s, i) => {
        const share = first > 0 && s.total != null ? s.total / first : 0
        const prev = i > 0 ? result.series[i - 1].total : null
        const step = prev && s.total != null ? s.total / prev : null
        return (
          <div key={s.key}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="min-w-0 break-words text-foreground-secondary">{name(s)}</span>
              <span className="shrink-0 tabular-nums font-semibold text-foreground">
                {valueText(s.total, s.format, cfg?.num)}
                {step != null && <span className="ms-1.5 font-normal text-foreground-muted">{(step * 100).toFixed(0)}%</span>}
              </span>
            </div>
            <div className="mt-1 h-3 rounded bg-surface-secondary overflow-hidden">
              <div className="h-full rounded" style={{ width: `${Math.max(2, share * 100)}%`, background: colorOf(cfg?.series?.[i]?.color, i) }} />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function useKeyName(result: WidgetResult, dimLabel: string | undefined) {
  const text = useWidgetText()
  return (k: string) => result.names?.[k] ?? (dimLabel ? text.value(dimLabel, k) : k)
}

export function DimView({ cfg, result, dimLabel }: { cfg: WidgetConfig; result: WidgetResult; dimLabel?: string }) {
  const keyName = useKeyName(result, dimLabel)
  const valueText = useValueText()
  const s = result.series[0]
  const { t } = useWidgetText()
  if (!result.labels.length) return <p className="text-xs text-foreground-muted py-8 text-center">{t('noData')}</p>
  if (cfg.type === 'pie' || cfg.type === 'donut') {
    const segments = result.labels.map((k, i) => ({ label: keyName(k), value: Math.max(0, s.values[i] ?? 0), color: colorOf(undefined, i) }))
    return <DonutSplit pie={cfg.type === 'pie'} segments={segments} centerValue={cfg.type === 'donut' ? valueText(s.total, s.format, cfg.num) : undefined} />
  }
  return <RankedBars items={result.labels.map((k, i) => ({ name: keyName(k), value: Math.max(0, s.values[i] ?? 0), sub: valueText(s.values[i], s.format, cfg.num) }))} />
}

export function TableView({ cfg, result, dimLabel, dimName }: { cfg?: WidgetConfig; result: WidgetResult; dimLabel?: string; dimName: string }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const keyName = useKeyName(result, dimLabel)
  const { t } = useWidgetText()
  const phone = useIsMobile()
  const rows = result.kind === 'total' ? [''] : result.labels
  if (result.kind !== 'total' && !rows.length) return <p className="text-xs text-foreground-muted py-8 text-center">{t('noData')}</p>
  const rowName = (k: string) => (result.kind === 'time' ? k : keyName(k))
  // A phone has no room for more than two columns of values: a row is a small block of names and values instead.
  if (phone && result.series.length > 2) {
    return (
      <ul data-part="rows" className="divide-y divide-border-default">
        {rows.map((k, i) => (
          <li key={k || i} className="py-2 first:pt-0 last:pb-0">
            {result.kind !== 'total' && <p className="break-words text-sm font-medium text-foreground">{rowName(k)}</p>}
            <dl className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-sm">
              {result.series.map((s) => (
                <Fragment key={s.key}>
                  <dt className="break-words text-foreground-muted">{name(s)}</dt>
                  <dd className="text-end tabular-nums text-foreground">{valueText(result.kind === 'total' ? s.total : s.values[i], s.format, cfg?.num)}</dd>
                </Fragment>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-start text-xs text-foreground-muted border-b border-border-default">
            {result.kind !== 'total' && <th className="py-2 pe-3 font-medium">{dimName}</th>}
            {result.series.map((s) => (
              <th key={s.key} className="py-2 ps-3 font-medium text-end md:whitespace-nowrap max-md:break-words">
                {name(s)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((k, i) => (
            <tr key={k || i} className="border-b border-border-default last:border-0">
              {result.kind !== 'total' && <td className="py-2 pe-3 text-foreground-secondary md:max-w-[16rem] md:truncate max-md:break-words">{rowName(k)}</td>}
              {result.series.map((s) => (
                <td key={s.key} className="py-2 ps-3 text-end tabular-nums text-foreground">
                  {valueText(result.kind === 'total' ? s.total : s.values[i], s.format, cfg?.num)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TimeView({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const { t } = useWidgetText()
  const india = useStoreIsIndia()
  const height = HEIGHT[cfg.h]
  // Weekday and hour-of-day buckets are categories, not dates.
  if (result.grain === 'weekday' || result.grain === 'hour_of_day') {
    const s = result.series[0]
    if (!s) return <p className="text-xs text-foreground-muted py-8 text-center">{t('noData')}</p>
    const label = (k: string) => (result.grain === 'weekday' ? t(`weekdays.${WEEKDAYS.indexOf(k) + 1}`) : `${k.padStart(2, '0')}:00`)
    return <RankedBars items={result.labels.map((k, i) => ({ name: label(k), value: Math.max(0, s.values[i] ?? 0), sub: valueText(s.values[i], s.format, cfg.num) }))} />
  }
  if (cfg.type === 'combo' || cfg.stack || cfg.labels || cfg.legend === false || (cfg.type === 'bar' && result.series.length > 1)) return <Columns cfg={cfg} result={result} />
  const kind = cfg.type === 'bar' ? 'bar' : 'line'
  // The left axis is the store's own money. Abroad Jeffi's rupees go with the counts, their sign in the name.
  const axis = (s: ResultSeries) => (s.format === 'money' || (s.format === 'charge' && india) ? 'money' : 'count')
  const label = (s: ResultSeries) => (s.format === 'charge' && !india ? `${name(s)} (${currencySymbol(PLATFORM_CURRENCY)})` : name(s))
  const defs: SeriesDef[] = result.series.map((s, i) => ({
    key: s.key,
    label: label(s),
    color: colorOf(cfg.series?.[i]?.color ?? (i === 0 ? cfg.color : undefined), i),
    kind: cfg.type === 'area' && i === 0 ? 'area' : kind,
    axis: axis(s),
    on: true,
  }))
  const withCompare = result.series.filter((s) => s.compareValues)
  for (const s of withCompare) {
    defs.push({ key: `${s.key}c`, label: t('previousOf', { name: label(s) }), color: 'rgb(148 163 184)', kind: 'line', axis: axis(s), on: false })
  }
  const points: ChartPoint[] = result.labels.map((label, i) => {
    const p: ChartPoint = { label }
    for (const s of result.series) {
      p[s.key] = chartValue(s.values[i], s.format)
      if (s.compareValues) p[`${s.key}c`] = chartValue(s.compareValues[i], s.format)
    }
    return p
  })
  const bucket = result.grain === 'hour' ? 'hour' : result.grain === 'week' ? 'week' : result.grain === 'day' ? 'day' : 'month'
  return <TrendChart points={points} series={defs} height={height} bucket={bucket} ariaLabel={cfg.title ?? defs[0]?.label} />
}

/** Bars side by side or on top of each other, bars with a line, values on the marks. */
function Columns({ cfg, result }: { cfg: WidgetConfig; result: WidgetResult }) {
  const name = useSeriesName()
  const valueText = useValueText()
  const { t } = useWidgetText()
  const tk = useTranslations('admin.kit')
  const locale = useLocale()
  const first = result.series[0]
  const bucket = result.grain === 'hour' ? 'hour' : result.grain === 'week' ? 'week' : result.grain === 'day' ? 'day' : 'month'
  const kindOf = (i: number): ColSeries['kind'] => (cfg.type === 'line' ? 'line' : cfg.type === 'area' ? (i === 0 ? 'area' : 'line') : cfg.type === 'combo' && i > 0 ? 'line' : 'bar')
  const list: ColSeries[] = result.series.map((s, i) => ({
    key: s.key,
    label: name(s),
    color: seriesColor(cfg.series?.[i]?.color ?? (i === 0 ? cfg.color : undefined), i),
    kind: kindOf(i),
    right: !!first && s.format !== first.format,
    values: s.values,
    text: (v) => valueText(v, s.format, cfg.num),
  }))
  for (const s of result.series.filter((x) => x.compareValues)) {
    list.push({ key: `${s.key}c`, label: t('previousOf', { name: name(s) }), color: 'rgb(148 163 184)', kind: 'line', right: !!first && s.format !== first.format, values: s.compareValues!, text: (v) => valueText(v, s.format, cfg.num) })
  }
  const rightOne = result.series.find((s) => first && s.format !== first.format)
  const tick = (format: ResultSeries['format']) => (v: number) => valueText(v, format, { short: true })
  return (
    <ColumnsChart
      labels={result.labels}
      series={list}
      stack={cfg.stack === 'stack' || (cfg.stack !== 'group' && !!cfg.split)}
      marks={cfg.labels}
      legend={cfg.legend !== false}
      height={HEIGHT[cfg.h]}
      step={(k, full) => formatBucket(k, bucket, full, { locale, weekOf: (day) => tk('charts.weekOf', { day }) })}
      ticks={[tick(first?.format ?? 'number'), tick(rightOne?.format ?? 'number')]}
      ariaLabel={cfg.title ?? list[0]?.label ?? ''}
    />
  )
}
