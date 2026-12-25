'use client'

import Link from 'next/link'
import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { useSubscriptionsInsights } from './subscriptions-insights'
import { intervalText } from '../_status'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { SUBSCRIPTION_FIELDS, SUBSCRIPTION_SEARCH } from '@/lib/filters/fields/subscriptions'
import { AttentionList, PeriodBar, useOverviewData, usePeriod } from '@/components/admin/overview/kit'
import SubscriptionsOverviewSkeleton from './SubscriptionsOverviewSkeleton'
import { Badge, Kpi, Section, Table, count, money, pct, when } from '@/components/admin/channels/ui'
import { RankedBars, TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import type { SubscriptionOverview } from '@/lib/overviews/subscriptions'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const seriesDefs = (t: (key: string) => string): SeriesDef[] => [
  { key: 'billed', label: t('subscriptions.overview.billed'), color: 'rgb(16 185 129)', kind: 'area', axis: 'money' },
  { key: 'newSubs', label: t('subscriptions.overview.new'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'count' },
  { key: 'cancelled', label: t('subscriptions.status.cancelled'), color: 'rgb(239 68 68)', kind: 'line', axis: 'count' },
]

export default function SubscriptionsOverview() {
  const t = useTranslations('admin.commerce')
  const insights = useSubscriptionsInsights()
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(SUBSCRIPTION_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<SubscriptionOverview>(
    `/api/admin/subscriptions/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="subscriptions"
        fields={SUBSCRIPTION_FIELDS}
        search={SUBSCRIPTION_SEARCH}
        period
        noun={t('subscriptions.title')}
        tab="overview"
      />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {!data ? loading && <SubscriptionsOverviewSkeleton /> : <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: SubscriptionOverview }) {
  const t = useTranslations('admin.commerce')
  const series = useMemo(() => seriesDefs(t), [t])
  const s = d.snapshot
  const c = d.kpis.current
  const p = d.kpis.previous
  const subLink = (r: { href: string; customer: string }) => (
    <Link href={ap(r.href)} className="text-accent-500 hover:underline">
      {r.customer}
    </Link>
  )
  return (
    <>
      <WidgetArea area="subscriptions.overview.kpis">
        <Kpi label={t('subscriptions.status.active')} value={count(s.active)} sub={t('subscriptions.overview.pausedSub', { count: s.paused, shown: count(s.paused) })} highlight />
        <Kpi label="MRR" value={money(s.mrr)} sub={`ARR ${money(s.arr)}`} />
        <Kpi label={t('subscriptions.overview.new')} value={count(c.newSubs)} delta={delta(c.newSubs, p.newSubs)} sub={`+${money(c.newMrr)} MRR`} />
        <Kpi
          label={t('subscriptions.status.cancelled')}
          value={count(c.cancelled)}
          delta={delta(c.cancelled, p.cancelled)}
          invert
          sub={`-${money(c.churnedMrr)} MRR`}
        />
        <Kpi
          label={t('subscriptions.overview.churn')}
          value={pct(c.churnRate)}
          delta={delta(c.churnRate, p.churnRate)}
          invert
          sub={t('subscriptions.overview.churnBase', { count: count(c.base) })}
        />
        <Kpi label={t('subscriptions.overview.netNew')} value={`${c.netNew > 0 ? '+' : ''}${count(c.netNew)}`} delta={delta(c.netNew, p.netNew)} />
        <Kpi
          label={t('subscriptions.overview.billed')}
          value={money(c.billed)}
          delta={delta(c.billed, p.billed)}
          sub={t('subscriptions.overview.chargesSub', { charges: c.charges, chargesShown: count(c.charges), renewals: c.renewals, renewalsShown: count(c.renewals) })}
        />
        <Kpi label={t('subscriptions.overview.renewalsDue')} value={count(s.due)} sub={money(s.dueAmount)} />
        <Kpi
          label={t('subscriptions.overview.failedRenewals')}
          value={count(s.halted + s.retrying)}
          sub={t('subscriptions.overview.haltedSub', { halted: count(s.halted), retrying: count(s.retrying) })}
        />
        <Kpi label={t('subscriptions.overview.ending')} value={count(s.ending)} />
      </WidgetArea>
      <p className="text-[11px] text-foreground-muted -mt-2">{t('subscriptions.overview.note')}</p>

      <WidgetArea area="subscriptions.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <AttentionList
          items={d.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))}
          title={t('subscriptions.overview.needsAttention')}
          empty={t('subscriptions.overview.nothingNeedsAttention')}
        />
        <Section title={t('subscriptions.overview.failedRenewals')}>
          <Table
            rows={d.failing}
            rowKey={r => r.id}
            empty={t('subscriptions.overview.noFailedRenewals')}
            cols={[
              { key: 'customer', label: t('subscriptions.cols.customer'), render: subLink },
              { key: 'product', wrap: true, label: t('subscriptions.cols.product'), render: r => r.product },
              {
                key: 'status',
                label: t('subscriptions.cols.status'),
                render: r => (
                  <Badge tone={r.status === 'halted' ? 'red' : 'amber'}>
                    {r.status === 'halted' ? t('subscriptions.overview.halted') : t('subscriptions.overview.retrying')}
                  </Badge>
                ),
              },
              { key: 'amount', label: t('subscriptions.cols.perCycle'), num: true, render: r => money(r.amount, 2) },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="subscriptions.overview.trend" kind="blocks" cols={1}>
      <Section title={t('subscriptions.overview.overTime')}>
        <TrendChart
          points={d.series}
          bucket={d.bucket}
          series={series}
          ariaLabel={t('subscriptions.overview.chartAria')}
        />
      </Section>
      </WidgetArea>

      <WidgetArea area="subscriptions.overview.charts" kind="blocks" cols={3} className="grid grid-cols-1 lg:grid-cols-3 gap-5 max-md:gap-4">
        <Section title={t('subscriptions.overview.dueSoon')}>
          <Table
            rows={d.dueSoon}
            rowKey={r => r.id}
            empty={t('subscriptions.overview.noneDue')}
            cols={[
              { key: 'customer', label: t('subscriptions.cols.customer'), render: subLink },
              { key: 'due', label: t('subscriptions.cols.due'), render: r => when(r.dueAt as string | null) },
              { key: 'amount', label: t('subscriptions.cols.amount'), num: true, render: r => money(r.amount, 2) },
            ]}
          />
        </Section>
        <Section title={t('subscriptions.overview.mrrByProduct')}>
          <RankedBars
            items={d.byProduct.map(r => ({ name: r.name, value: r.mrr, sub: `${money(r.mrr)} (${count(r.active)})` }))}
          />
        </Section>
        <Section title={t('subscriptions.overview.byPlan')}>
          <RankedBars
            items={d.byInterval.map(r => ({
              name: r.interval ? intervalText(t, r.interval, r.label) : t('subscriptions.interval.other'),
              value: r.mrr,
              sub: `${money(r.mrr)} (${count(r.active)})`,
            }))}
            barClass="bg-blue-500"
          />
        </Section>
      </WidgetArea>
    </>
  )
}
