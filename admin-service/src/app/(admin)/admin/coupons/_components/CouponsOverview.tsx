'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { useCouponsInsights } from './coupons-insights'
import { ListFilters, useFilterQuery, SplitRow } from '@/components/admin/kit'
import { COUPON_ALIASES, COUPON_FIELDS, COUPON_SEARCH } from '@/lib/filters/fields/coupons'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Badge, Banner, Kpi, Section, Table, pct } from '@/components/admin/channels/ui'
import { TrendChart, RankedBars, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { delta, type Bucket } from '@/lib/overview/period'
import type { CouponState, CouponTotals } from '@/lib/overviews/coupons'
import { ap } from '@/lib/shared/admin-path'
import CouponsOverviewLoading from './CouponsOverviewLoading'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

interface TopCoupon {
  id: string
  code: string
  source: string
  redemptions: number
  customers: number
  discount: number
  revenue: number
}
interface Data {
  bucket: Bucket
  current: CouponTotals
  previous_totals: CouponTotals
  series: { label: string; redemptions: number; discount: number }[]
  top: TopCoupon[]
  sources: { source: string; redemptions: number; discount: number }[]
  state: CouponState
  expiring: { id: string; code: string; valid_until: string; times_used: number; usage_limit: number | null }[]
  unused: { id: string; code: string; created_at: string }[]
  attention: AttentionItem[]
}

const view = (id: string) => ap(`/admin/coupons/${id}/view`)

export default function CouponsOverview() {
  const t = useTranslations('admin.commerce')
  const { money, count, when } = useStoreKpiFormats()
  const insights = useCouponsInsights()
  const series: SeriesDef[] = [
    { key: 'discount', label: t('coupons.overview.discountGiven'), color: 'rgb(224 123 63)', kind: 'bar', axis: 'money', on: true },
    { key: 'redemptions', label: t('coupons.overview.redemptions'), color: 'rgb(59 130 246)', kind: 'line', axis: 'count', on: true },
  ]
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(COUPON_FIELDS, { aliases: COUPON_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/coupons/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const c = data?.current
  const p = data?.previous_totals

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="coupons"
        fields={COUPON_FIELDS}
        aliases={COUPON_ALIASES}
        search={COUPON_SEARCH}
        period
        noun={t('coupons.title')}
        tab="overview"
      />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading || !data || !c || !p ? (
        !error && <CouponsOverviewLoading />
      ) : (
        <>
          <WidgetArea area="coupons.overview.kpis">
            <Kpi
              label={t('coupons.overview.redemptions')}
              value={count(c.redemptions)}
              delta={delta(c.redemptions, p.redemptions)}
              sub={t('coupons.overview.customersSub', { count: c.customers, shown: count(c.customers) })}
            />
            <Kpi label={t('coupons.overview.discountGiven')} value={money(c.discount)} delta={delta(c.discount, p.discount)} invert />
            <Kpi
              label={t('coupons.overview.revenueWithCoupon')}
              value={money(c.coupon_revenue)}
              delta={delta(c.coupon_revenue, p.coupon_revenue)}
              sub={t('coupons.overview.ordersSub', { count: c.coupon_orders, shown: count(c.coupon_orders) })}
              highlight
            />
            <Kpi
              label={t('coupons.overview.discountRate')}
              value={pct(c.discount_rate)}
              delta={delta(c.discount_rate, p.discount_rate)}
              invert
              sub={t('coupons.overview.discountRateSub')}
            />
            <Kpi
              label={t('coupons.overview.ordersWithCoupon')}
              value={pct(c.order_share)}
              delta={delta(c.order_share, p.order_share)}
              sub={t('coupons.overview.revenueShare', { share: pct(c.revenue_share) })}
            />
            <Kpi
              label={t('coupons.overview.activeCoupons')}
              value={count(data.state.active)}
              sub={t('coupons.overview.expiringSub', { count: data.state.expiring, shown: count(data.state.expiring) })}
            />
          </WidgetArea>

          <WidgetArea area="coupons.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>

          <WidgetArea area="coupons.overview.charts" kind="blocks" cols={1}>
          <SplitRow
            scroll="narrow"
            wide={
              <Section title={t('coupons.overview.redemptionsAndDiscount')}>
                <TrendChart
                  points={data.series}
                  series={series}
                  bucket={data.bucket}
                  height={220}
                  ariaLabel={t('coupons.overview.chartLabel')}
                />
              </Section>
            }
            narrow={
              <Section title={t('coupons.overview.bySource')}>
                {data.sources.length ? (
                  <RankedBars
                    items={data.sources.map(s => ({
                      name: s.source === 'manual' ? t('coupons.overview.manual') : s.source === 'auto' ? t('coupons.overview.autoGenerated') : s.source,
                      value: s.redemptions,
                      sub: money(s.discount),
                    }))}
                    unit={t('coupons.overview.usesUnit')}
                  />
                ) : (
                  <p className="text-sm text-foreground-muted">{t('coupons.overview.noRedemptions')}</p>
                )}
              </Section>
            }
          />
          </WidgetArea>

          <WidgetArea area="coupons.overview.top" kind="blocks" cols={1}>
          <Section
            title={t('coupons.overview.topCoupons')}
            action={
              <Link href={ap('/admin/coupons?tab=list')} className="text-xs text-accent-500 hover:underline">
                {t('coupons.overview.allCoupons')}
              </Link>
            }
          >
            <Table
              rows={data.top}
              rowKey={r => r.id}
              empty={t('coupons.overview.noCouponsUsed')}
              cols={[
                {
                  key: 'code',
                  label: t('coupons.columns.code'),
                  render: r => (
                    <Link href={view(r.id)} className="font-mono text-accent-500 hover:underline">
                      {r.code}
                    </Link>
                  ),
                },
                {
                  key: 'source',
                  label: t('coupons.columns.source'),
                  render: r => <Badge tone={r.source === 'manual' ? 'muted' : 'blue'}>{r.source === 'manual' ? t('coupons.overview.manual') : r.source === 'auto' ? t('coupons.overview.autoGenerated') : r.source}</Badge>,
                },
                { key: 'uses', label: t('coupons.columns.uses'), num: true, render: r => count(r.redemptions), sort: r => r.redemptions },
                { key: 'cust', label: t('coupons.columns.customers'), num: true, hideUnder: 'lg', render: r => count(r.customers), sort: r => r.customers },
                { key: 'disc', label: t('coupons.columns.discount'), num: true, render: r => money(r.discount), sort: r => r.discount },
                { key: 'rev', label: t('coupons.columns.revenue'), num: true, render: r => money(r.revenue), sort: r => r.revenue },
              ]}
            />
          </Section>
          </WidgetArea>

          <WidgetArea area="coupons.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Section title={t('coupons.overview.expiringSoon')}>
              <Table
                rows={data.expiring}
                rowKey={r => r.id}
                empty={t('coupons.overview.nothingExpires')}
                cols={[
                  {
                    key: 'code',
                    label: t('coupons.columns.code'),
                    render: r => (
                      <Link href={view(r.id)} className="font-mono text-accent-500 hover:underline">
                        {r.code}
                      </Link>
                    ),
                  },
                  { key: 'until', label: t('coupons.columns.expires'), render: r => when(r.valid_until) },
                  {
                    key: 'used',
                    label: t('coupons.columns.used'),
                    num: true,
                    render: r => `${count(r.times_used)}${r.usage_limit ? ` / ${count(r.usage_limit)}` : ''}`,
                  },
                ]}
              />
            </Section>
            <Section title={t('coupons.overview.neverUsed')}>
              <Table
                rows={data.unused}
                rowKey={r => r.id}
                empty={t('coupons.overview.allUsed')}
                cols={[
                  {
                    key: 'code',
                    label: t('coupons.columns.code'),
                    render: r => (
                      <Link href={view(r.id)} className="font-mono text-accent-500 hover:underline">
                        {r.code}
                      </Link>
                    ),
                  },
                  { key: 'created', label: t('coupons.columns.created'), render: r => when(r.created_at) },
                ]}
              />
            </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
