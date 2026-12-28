'use client'

import { useCallback, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Kpi, Banner, count, money, pct } from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { areaFromEndpoint } from '@/lib/dashboards/layout'
import type { ListCardProps } from '@/lib/filters/card-filters'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { delta, parsePeriod, type PeriodPreset } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import type { StripKpi } from '@/lib/overviews/orders'
import { LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'
import { useStoreKpiFormats, type StoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

// Shared by the orders and fulfilment overviews (Orders, Delhivery, Returns, Replacements,
// Packing slips, Labels, Scan).

/** `?tab=` (or `opts.param`) with a fallback or a legacy-URL guess; switching keeps the other params. */
export function useTab<T extends string>(
  ids: readonly T[],
  fallback: T,
  opts?: { param?: string; legacy?: (sp: URLSearchParams) => T | null }
) {
  const param = opts?.param ?? 'tab'
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const raw = sp.get(param) as T | null
  const tab: T = raw && ids.includes(raw) ? raw : (opts?.legacy?.(new URLSearchParams(sp.toString())) ?? fallback)
  const set = useCallback(
    (t: T) => {
      const q = new URLSearchParams(sp.toString())
      q.set(param, t)
      router.replace(`${pathname}?${q}`, { scroll: false })
    },
    [sp, router, pathname, param]
  )
  return [tab, set] as const
}

// A next-intl translator scoped to admin.commerce; without one the unit stays English.
type Duration = (key: string, values: { value: string }) => string

export const fmtDays = (d: number | null | undefined, t?: Duration) => {
  if (d == null || !Number.isFinite(d)) return '-'
  const value = d.toFixed(1)
  return t ? t('orders.duration.days', { value }) : `${value} days`
}
export const fmtHours = (h: number | null | undefined, t?: Duration) => {
  if (h == null || !Number.isFinite(h)) return '-'
  if (h >= 48) return fmtDays(h / 24, t)
  const value = h.toFixed(1)
  return t ? t('orders.duration.hours', { value }) : `${value} h`
}

/** Admin-host aware hrefs for the attention list. */
export const withAp = (items: AttentionItem[]) => items.map(i => (i.href ? { ...i, href: ap(i.href) } : i))

/** `f` is the store's formatters (useStoreKpiFormats); India's shared helpers when not given. */
export function fmtStrip(k: Pick<StripKpi, 'format'>, v: number | null, t?: Duration, f: Pick<StoreKpiFormats, 'money' | 'count'> = { money, count }) {
  switch (k.format) {
    case 'money':
      return f.money(v)
    case 'pct':
      return pct(v)
    case 'hours':
      return fmtHours(v, t)
    case 'days':
      return fmtDays(v, t)
    default:
      return f.count(v)
  }
}

interface StripData {
  kpis: StripKpi[]
  attention: AttentionItem[]
}

/** Overview tab for work-queue pages: period bar, KPIs and the needs-attention list. `local` keeps
 * the period in component state for pages whose own ?from&to mean something else. */
export function OverviewPanel<T extends StripData>({
  endpoint,
  extra,
  local,
  fallback = '30d',
  query,
  filters,
  cardFilters,
  kpis = [],
}: {
  endpoint: string
  extra?: (d: T) => React.ReactNode
  local?: boolean
  fallback?: PeriodPreset
  /** A list's canonical filter query, appended to the fetch. */
  query?: string
  /** The list's filter bar, under the PeriodBar. */
  filters?: React.ReactNode
  /** The list's filters in use for changed cards: those a card follows, and by name the others. */
  cardFilters?: Pick<ListCardProps, 'filters' | 'unfiltered'>
  /** The strip's KPI labels, shown while it loads. */
  kpis?: string[]
}) {
  const t = useTranslations('admin.commerce')
  const kf = useStoreKpiFormats()
  const [urlPeriod, setUrlPeriod] = usePeriod(fallback)
  const [localPeriod, setLocalPeriod] = useState(() => parsePeriod(null, null, undefined, fallback))
  const [period, setPeriod] = local ? [localPeriod, setLocalPeriod] : [urlPeriod, setUrlPeriod]
  const { data, error, loading, reload } = useOverviewData<T>(
    `${endpoint}?from=${period.from}&to=${period.to}${query ? `&${query}` : ''}`
  )
  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} />
      {filters}
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? (
        <>
          <LoadingKpis labels={kpis} />
          <LoadingSection title={t('orders.overview.needsAttention')} lines={3} />
        </>
      ) : data ? (
        <>
          <WidgetArea area={areaFromEndpoint(endpoint)} period={period} filters={cardFilters?.filters} unfiltered={cardFilters?.unfiltered} outside className="grid gap-3 grid-cols-2 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1 md:grid-cols-3 xl:grid-cols-5">
            {data.kpis.map(k => (
              <Kpi
                key={k.key}
                label={k.label}
                value={fmtStrip(k, k.value, t, kf)}
                delta={k.previous == null ? null : delta(k.value, k.previous)}
                invert={k.invert}
                sub={k.sub}
              />
            ))}
          </WidgetArea>
          <WidgetArea area={areaFromEndpoint(endpoint, 'attention')} period={period} filters={cardFilters?.filters} unfiltered={cardFilters?.unfiltered} kind="blocks" cols={extra ? 2 : 1} className={`grid grid-cols-1 gap-3 ${extra ? 'lg:grid-cols-2' : ''}`}>
            <AttentionList items={withAp(data.attention)} />
            {extra?.(data)}
          </WidgetArea>
        </>
      ) : null}
    </div>
  )
}

/** Labelled bars for a small breakdown (reasons, channels). */
export function BreakdownBars({
  rows,
  format = count,
}: {
  rows: { label: string; value: number; sub?: string }[]
  format?: (v: number) => string
}) {
  const t = useTranslations('admin.commerce')
  if (!rows.length) return <p className="text-sm text-foreground-muted py-4 text-center">{t('orders.overview.nothingInPeriod')}</p>
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <ul className="space-y-2.5">
      {rows.map(r => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-foreground truncate" title={r.label}>{r.label}</span>
            <span className="tabular-nums text-foreground shrink-0">
              {format(r.value)}
              {r.sub && <span className="ms-1.5 text-xs text-foreground-muted">{r.sub}</span>}
            </span>
          </div>
          <div className="mt-1 h-1.5 bg-surface-secondary rounded-full overflow-hidden">
            <div
              className="h-full rounded-full bg-accent-500"
              style={{ width: `${Math.max(2, Math.round((r.value / max) * 100))}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  )
}
