'use client'

import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { customersInsights } from './customers-insights'
import Link from 'next/link'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { CUSTOMER_FIELDS, CUSTOMER_SEARCH } from '@/lib/filters/fields/customers'
import {
  AttentionList,
  PeriodBar,
  useOverviewData,
  usePeriod,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Banner, Kpi, pct } from '@/components/admin/channels/ui'
import { delta } from '@/lib/overview/period'
import type { CustomerState, CustomerTotals } from '@/lib/overviews/customers'
import { ap } from '@/lib/shared/admin-path'
import CustomersOverviewSkeleton from './CustomersOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useOwnCard } from '@/components/admin/kit/own-card'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressHasRegion } from '@/lib/shared/address-formats'

interface Data {
  current: CustomerTotals
  previous_totals: CustomerTotals
  top_states: { state: string; orders: number; customers: number; revenue: number }[]
  /** top_states holds towns: the store's country writes no state in its addresses. */
  by_town?: boolean
  state: CustomerState
  attention: AttentionItem[]
}

// Customers overview tab; cohorts, LTV and health are on the CRM overview.
export default function CustomersOverview() {
  const t = useTranslations('admin.customers')
  const { money, count } = useStoreKpiFormats()
  const [period, setPeriod] = usePeriod()
  // KPIs follow the list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(CUSTOMER_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/customers/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const c = data?.current
  const p = data?.previous_totals
  const region = useStoreConfig().region

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={customersInsights(t)} />} />
      <div data-tour="customers.filters">
      <ListFilters
        entity="customers"
        fields={CUSTOMER_FIELDS}
        search={CUSTOMER_SEARCH}
        period
        noun={t('customers.title')}
        tab="overview"
      />
      </div>
      {error && <Banner ok={false}>{error}</Banner>}
      {loading || !data || !c || !p ? (
        !error && <CustomersOverviewSkeleton byTown={!!region && !addressHasRegion(region.country)} />
      ) : (
        <>
          <WidgetArea area="customers.overview.kpis">
            <Kpi
              label={t('customers.overview.newAccounts')}
              value={count(c.new_accounts)}
              delta={delta(c.new_accounts, p.new_accounts)}
              sub={t('customers.overview.inTotal', { n: count(data.state.total_accounts) })}
            />
            <Kpi
              label={t('customers.overview.activeBuyers')}
              value={count(c.active_buyers)}
              delta={delta(c.active_buyers, p.active_buyers)}
              sub={t('customers.overview.paidAccounts')}
            />
            <Kpi
              label={t('customers.overview.repeatBuyers')}
              value={pct(c.repeat_rate)}
              delta={delta(c.repeat_rate, p.repeat_rate)}
              sub={t('customers.overview.repeatOf', { repeat: count(c.repeat_buyers), active: count(c.active_buyers) })}
            />
            <Kpi
              label={t('customers.overview.accountOrders')}
              value={count(c.account_orders)}
              delta={delta(c.account_orders, p.account_orders)}
            />
            <Kpi
              label={t('customers.overview.guestOrders')}
              value={count(c.guest_orders)}
              delta={delta(c.guest_orders, p.guest_orders)}
              sub={t('customers.overview.shareOfOrders', { share: pct(c.guest_share) })}
            />
            <Kpi label={t('customers.overview.revenue')} value={money(c.revenue)} delta={delta(c.revenue, p.revenue)} />
          </WidgetArea>
          <WidgetArea area="customers.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
            <TopStates rows={data.top_states} byTown={!!data.by_town} />
          </WidgetArea>
        </>
      )}
    </div>
  )
}

// The overview's own card, so it reads its slot in the area.
function TopStates({ rows, byTown }: { rows: Data['top_states']; byTown: boolean }) {
  const t = useTranslations('admin.customers')
  const { money, count } = useStoreKpiFormats()
  const { attrs, note, titleIcon } = useOwnCard()
  return (
    <div {...attrs} className="bg-surface-elevated border border-border-default rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
          {titleIcon}
          {byTown ? t('crm.geography.topCities') : t('customers.overview.topStates')}
          {note}
        </h3>
        <Link href={ap('/admin/crm')} className="text-xs text-accent-500 hover:underline max-md:relative max-md:hit-44">
          {t('customers.overview.crmLink')}
        </Link>
      </div>
      {rows.length ? (
        <ul className="divide-y divide-border-default text-sm">
          {rows.map(s => (
            <li key={s.state} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 truncate text-foreground" title={s.state}>{s.state}</span>
              <span className="text-foreground-muted tabular-nums whitespace-nowrap">
                {t('customers.overview.stateLine', { count: Number(s.orders), n: count(s.orders), revenue: money(s.revenue) })}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-foreground-muted">{t('customers.overview.noPaidOrders')}</p>
      )}
    </div>
  )
}
