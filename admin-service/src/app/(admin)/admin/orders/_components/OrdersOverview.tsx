'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { ordersInsights } from './orders-insights'
import { useSearchParams } from 'next/navigation'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { ORDER_ALIASES, ORDER_FIELDS, ORDER_SEARCH } from '@/lib/filters/fields/orders'
import { Kpi, Section, Banner, Table, count, money, pct } from '@/components/admin/channels/ui'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { DonutSplit, TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { MAX_SPAN_DAYS, delta, type Bucket, type Period } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import { BreakdownBars, fmtDays, fmtHours, withAp } from './overview-shared'
import OrdersOverviewSkeleton from './OrdersOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { addressHasRegion } from '@/lib/shared/address-formats'

interface Kpis {
  placed: number
  value: number
  paidValue: number
  aov: number | null
  cancelled: number
  cancelRate: number | null
  cod: number
  prepaid: number
  codValue: number
  codShare: number | null
  shipped: number
  dispatchHours: number | null
  rto: number
  rtoRate: number | null
  delivered: number
  transitDays: number | null
  orderToDoorDays: number | null
  onTimeRate: number | null
}

interface Data {
  period: Period
  previous: Period
  bucket: Bucket
  handlingDays: number
  kpis: { current: Kpis; previous: Kpis }
  snapshot: { toConfirm: number; toShip: number; lateToShip: number; oldestPending: string | null }
  pipeline: { status: string; label: string; count: number; value: number }[]
  series: { label: string; orders: number; value: number; shipped: number }[]
  bySource: { source: string; label: string; orders: number; value: number }[]
  byState: { state: string; orders: number; value: number }[]
  /** byState holds towns: the store's country writes no state in its addresses. */
  byTown?: boolean
  cancellations: { reason: string; label: string; count: number; value: number }[]
  attention: AttentionItem[]
}

export default function OrdersOverview() {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const byTown = !!region && !addressHasRegion(region.country)
  const insights = useMemo(() => ordersInsights(t, india), [t, india])
  const [period, setPeriod] = usePeriod()
  const sp = useSearchParams()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(ORDER_FIELDS, { aliases: ORDER_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/orders/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const clamped = !!sp.get('from') && sp.get('from') !== period.from

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="orders"
        fields={ORDER_FIELDS}
        aliases={ORDER_ALIASES}
        search={ORDER_SEARCH}
        period
        noun={t('orders.page.noun')}
        tab="overview"
      />
      {clamped && (
        <p className="text-xs text-foreground-muted">
          {t('orders.overview.clamped', { max: MAX_SPAN_DAYS, from: period.from, to: period.to })}
        </p>
      )}
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <OrdersOverviewSkeleton india={india} byTown={byTown} /> : data ? <Body d={data} filters={filters} /> : null}
    </div>
  )
}

function Body({ d, filters }: { d: Data; filters: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('admin.customers')
  const india = useStoreIsIndia()
  const cur = useStoreConfig().region?.currency
  const series = useMemo<SeriesDef[]>(
    () => [
      { key: 'value', label: t('orders.overview.kpi.orderValue'), color: 'rgb(224 123 63)', kind: 'area', axis: 'money', on: true },
      { key: 'orders', label: t('orders.page.title'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
      { key: 'shipped', label: t('orders.overview.kpi.shipped'), color: 'rgb(16 185 129)', kind: 'line', axis: 'count', on: false },
    ],
    [t],
  )
  const c = d.kpis.current
  const p = d.kpis.previous
  const listHref = (patch: Record<string, string>) => {
    const q = new URLSearchParams(filters)
    for (const [k, v] of Object.entries(patch)) q.set(k, v)
    return ap(`/admin/orders?tab=list&${q}`)
  }

  const places = (
    <Table
      rows={d.byState}
      rowKey={r => r.state}
      empty={t('orders.overview.noOrdersInPeriod')}
      cols={[
        { key: 'state', label: d.byTown ? t('quotations.cols.city') : t('orders.overview.state'), render: r => r.state },
        { key: 'orders', label: t('orders.page.title'), num: true, render: r => count(r.orders, cur), sort: r => r.orders },
        { key: 'value', label: t('orders.overview.value'), num: true, render: r => money(r.value, 0, cur), sort: r => r.value },
        {
          key: 'share',
          label: t('orders.overview.share'),
          num: true,
          render: r => pct(c.value ? r.value / c.value : null),
        },
      ]}
    />
  )

  return (
    <>
      <WidgetArea area="orders.overview.kpis">
        <Kpi label={t('orders.overview.kpi.ordersPlaced')} value={count(c.placed, cur)} delta={delta(c.placed, p.placed)} highlight />
        <Kpi label={t('orders.overview.kpi.orderValue')} value={money(c.value, 0, cur)} delta={delta(c.value, p.value)} sub={t('orders.overview.kpi.excludesCancelled')} />
        <Kpi label={t('orders.overview.kpi.averageOrder')} value={money(c.aov, 0, cur)} delta={delta(c.aov, p.aov)} />
        <Kpi label={t('orders.overview.kpi.paidRevenue')} value={money(c.paidValue, 0, cur)} delta={delta(c.paidValue, p.paidValue)} />
        <Kpi
          label={t('orders.overview.kpi.cancelRate')}
          value={pct(c.cancelRate)}
          delta={delta(c.cancelRate, p.cancelRate)}
          invert
          sub={t('orders.overview.kpi.cancelledSub', { count: count(c.cancelled, cur) })}
        />
        {/* Cash on delivery is India's. */}
        {india && (
          <Kpi
            label={t('orders.overview.kpi.codShare')}
            value={pct(c.codShare)}
            delta={delta(c.codShare, p.codShare)}
            sub={t('orders.overview.kpi.codSplit', { cod: count(c.cod, cur), prepaid: count(c.prepaid, cur) })}
          />
        )}
        <Kpi label={t('orders.overview.kpi.shipped')} value={count(c.shipped, cur)} delta={delta(c.shipped, p.shipped)} />
        <Kpi
          label={t('orders.overview.kpi.timeToDispatch')}
          value={fmtHours(c.dispatchHours, t)}
          delta={delta(c.dispatchHours, p.dispatchHours)}
          invert
          sub={t('orders.overview.kpi.target', { days: d.handlingDays })}
        />
        <Kpi label={t('orders.overview.kpi.delivered')} value={count(c.delivered, cur)} delta={delta(c.delivered, p.delivered)} />
        <Kpi
          label={t('orders.overview.kpi.timeInTransit')}
          value={fmtDays(c.transitDays, t)}
          delta={delta(c.transitDays, p.transitDays)}
          invert
          sub={t('orders.overview.kpi.orderToDoor', { time: fmtDays(c.orderToDoorDays, t) })}
        />
        <Kpi
          label={t('orders.overview.kpi.onTime')}
          value={pct(c.onTimeRate)}
          delta={delta(c.onTimeRate, p.onTimeRate)}
          sub={t('orders.overview.kpi.byPromisedDate')}
        />
        {india && (
          <Kpi
            label={t('orders.overview.kpi.rtoRate')}
            value={pct(c.rtoRate)}
            delta={delta(c.rtoRate, p.rtoRate)}
            invert
            sub={t('orders.overview.kpi.returnedToOrigin', { count: count(c.rto, cur) })}
          />
        )}
      </WidgetArea>

      <WidgetArea area="orders.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AttentionList items={withAp(d.attention)} />
        <Section title={t('orders.overview.openOrdersNow')}>
          <div className="grid grid-cols-3 gap-2 mb-4 text-center">
            <Link href={listHref({ status: 'pending' })} className="rounded-lg bg-surface-secondary p-2 hover:bg-surface">
              <p className="text-lg font-bold tabular-nums text-foreground">{count(d.snapshot.toConfirm, cur)}</p>
              <p className="text-xs text-foreground-muted">{t('orders.overview.toConfirm')}</p>
            </Link>
            <Link href={ap('/admin/packing-slips')} className="rounded-lg bg-surface-secondary p-2 hover:bg-surface">
              <p className="text-lg font-bold tabular-nums text-foreground">{count(d.snapshot.toShip, cur)}</p>
              <p className="text-xs text-foreground-muted">{t('orders.overview.toShip')}</p>
            </Link>
            <Link href={listHref({ late_to_ship: 'true' })} className="rounded-lg bg-surface-secondary p-2 hover:bg-surface">
              <p
                className={`text-lg font-bold tabular-nums ${d.snapshot.lateToShip ? 'text-red-500' : 'text-foreground'}`}
              >
                {count(d.snapshot.lateToShip, cur)}
              </p>
              <p className="text-xs text-foreground-muted">{t('orders.overview.lateToShip')}</p>
            </Link>
          </div>
          <ul className="divide-y divide-border-default text-sm">
            {d.pipeline
              .filter(s => s.count > 0)
              .map(s => (
                <li key={s.status}>
                  <Link
                    href={listHref({ status: s.status })}
                    className="flex items-center justify-between gap-3 py-2 max-md:min-h-control hover:text-accent-500"
                  >
                    <span className="text-foreground">{s.label}</span>
                    <span className="tabular-nums text-foreground-muted">
                      {count(s.count, cur)} <span className="ms-2">{money(s.value, 0, cur)}</span>
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
        </Section>
      </WidgetArea>

      <WidgetArea area="orders.overview.trend" kind="blocks" cols={1}>
      <Section title={t('orders.overview.ordersOverTime')}>
        <TrendChart
          points={d.series}
          series={series}
          bucket={d.bucket}
          height={240}
          ariaLabel={t('orders.overview.chartLabel')}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="orders.overview.charts" kind="blocks" cols={india ? 3 : 2} className={india ? 'grid grid-cols-1 gap-4 lg:grid-cols-3' : 'grid grid-cols-1 gap-4 lg:grid-cols-2'}>
        {india && (
          <Section title={t('orders.overview.paymentMix')}>
            {c.cod + c.prepaid ? (
              <DonutSplit
                segments={[
                  { label: t('orders.overview.prepaid'), value: c.prepaid, color: 'rgb(16 185 129)' },
                  { label: t('orders.overview.cashOnDelivery'), value: c.cod, color: 'rgb(234 179 8)' },
                ]}
                centerLabel={t('orders.overview.centerOrders')}
                centerValue={count(c.cod + c.prepaid, cur)}
              />
            ) : (
              <p className="text-sm text-foreground-muted">{t('orders.overview.noOrdersInPeriod')}</p>
            )}
            <p className="mt-3 text-xs text-foreground-muted">{t('orders.overview.codValue', { value: money(c.codValue, 0, cur) })}</p>
          </Section>
        )}
        <Section title={t('orders.overview.byChannel')}>
          <BreakdownBars
            rows={d.bySource.map(s => ({ label: s.label, value: s.value, sub: t('orders.overview.ordersCount', { count: count(s.orders, cur) }) }))}
            format={v => money(v, 0, cur)}
          />
        </Section>
        <Section title={t('orders.overview.cancellationsByReason')}>
          <BreakdownBars rows={d.cancellations.map(r => ({ label: r.label, value: r.count, sub: money(r.value, 0, cur) }))} />
        </Section>
      </WidgetArea>

      <WidgetArea area="orders.overview.states" kind="blocks" cols={1}>
      {d.byTown ? (
        <Section title={tc('crm.geography.topCities')}>{places}</Section>
      ) : (
        <Section title={t('orders.overview.topStates')}>{places}</Section>
      )}
      </WidgetArea>
    </>
  )
}
