'use client'

import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { b2bCustomersInsights } from './b2b-customers-insights'
import Link from 'next/link'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi, Section, Table } from '@/components/admin/channels/ui'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import type { OverviewKpi } from '@/lib/overviews/ops-kpi'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters, useFilterQuery, SplitRow } from '@/components/admin/kit'
import { B2B_ALIASES, B2B_FIELDS, B2B_SEARCH } from '@/lib/filters/fields/business-customers'
import B2bCustomersOverviewSkeleton from './B2bCustomersOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Data {
  kpis: OverviewKpi[]
  bucket: 'day' | 'week' | 'month'
  series: { label: string; sales: number; orders: number }[]
  accounts: { approved: number; pending: number; rejected: number }
  top_customers: {
    key: string
    user_id: string | null
    name: string
    sales: number
    orders: number
    outstanding: number
  }[]
  pending: { user_id: string; company_name: string; created_at: string }[]
  attention: AttentionItem[]
}

const SERIES: Omit<SeriesDef, 'label'>[] = [
  { key: 'sales', color: 'rgb(16 185 129)', kind: 'area', axis: 'money', on: true },
  { key: 'orders', color: 'rgb(224 123 63)', kind: 'bar', axis: 'count', on: true },
]

// Server KPI key to message key.
// i18n-keys: admin.customers.business.customers.kpi.*
const KPI_KEY: Record<string, string> = {
  sales: 'sales', orders: 'orders', aov: 'avgOrder', buyers: 'activeBuyers', accounts: 'approvedAccounts',
  applications: 'newApplications', outstanding: 'creditOutstanding', overdue: 'over30Days',
}

export default function B2bCustomersOverview() {
  const { formatKpi, money, count, when } = useStoreKpiFormats()
  const t = useTranslations('admin.customers')
  const india = useStoreIsIndia()
  const kpiLabel = (key: string, fallback: string) => {
    const path = `business.customers.kpi.${KPI_KEY[key] ?? key}`
    return t.has(path) ? t(path) : fallback
  }
  const series: SeriesDef[] = SERIES.map(s => ({ ...s, label: s.key === 'sales' ? t('business.customers.kpi.sales') : t('business.col.orders') }))
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the account list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(B2B_FIELDS, { aliases: B2B_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/business/customers/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={b2bCustomersInsights(t)} />} />
      <ListFilters
        entity="business_customers"
        fields={B2B_FIELDS}
        aliases={B2B_ALIASES}
        search={india ? B2B_SEARCH : { ...B2B_SEARCH, placeholder: t('business.abroad.search') }}
        period
        noun={t('business.customers.noun')}
        tab="overview"
        exportable
      />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading || !data ? (
        !error && <B2bCustomersOverviewSkeleton />
      ) : (
        <>
          <WidgetArea area="business.customers.overview.kpis">
            {data.kpis.map(k => (
              <Kpi
                key={k.key}
                label={kpiLabel(k.key, k.label)}
                value={formatKpi(k.value, k.format)}
                delta={k.delta}
                invert={k.invert}
                sub={k.sub}
              />
            ))}
          </WidgetArea>
          <WidgetArea area="business.customers.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>
          <WidgetArea area="business.customers.overview.trend" kind="blocks" cols={1}>
          <Section title={t('business.customers.kpi.sales')}>
            <TrendChart points={data.series} bucket={data.bucket} series={series} ariaLabel={t('business.customers.overview.salesAndOrders')} />
          </Section>
          </WidgetArea>
          <WidgetArea area="business.customers.overview.lists" kind="blocks" cols={1}>
          <SplitRow
            scroll="narrow"
            wide={
              <Section title={t('business.topCustomers')}>
                <Table
                  rows={data.top_customers}
                  rowKey={r => r.key}
                  empty={t('business.customers.overview.noOrders')}
                  cols={[
                    {
                      key: 'name',
                      wrap: true,
                      label: t('business.col.customer'),
                      render: r =>
                        r.user_id ? (
                          <Link
                            href={ap(`/admin/business/customers/${r.user_id}/view`)}
                            className="hover:text-accent-500 hover:underline"
                          >
                            {r.name}
                          </Link>
                        ) : (
                          r.name
                        ),
                    },
                    { key: 'orders', label: t('business.col.orders'), num: true, render: r => count(r.orders), sort: r => r.orders },
                    { key: 'sales', label: t('business.col.sales'), num: true, render: r => money(r.sales), sort: r => r.sales },
                    {
                      key: 'out',
                      label: t('business.col.outstanding'),
                      num: true,
                      render: r => money(r.outstanding),
                      sort: r => r.outstanding,
                    },
                  ]}
                />
              </Section>
            }
            narrow={
              <Section title={t('business.customers.overview.applications')}>
                {data.pending.length === 0 ? (
                  <p className="text-sm text-foreground-muted">{t('business.customers.overview.noApplications')}</p>
                ) : (
                  <ul className="divide-y divide-border-default">
                    {data.pending.map(p => (
                      <li key={p.user_id}>
                        <Link
                          href={ap(`/admin/business/customers/${p.user_id}/view`)}
                          className="flex items-center justify-between gap-2 py-2 max-md:min-h-control text-sm hover:text-accent-500"
                        >
                          <span className="min-w-0 truncate" title={p.company_name}>{p.company_name}</span>
                          <span className="text-xs text-foreground-muted whitespace-nowrap">{when(p.created_at)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-foreground-muted">
                  {t('business.customers.overview.accountsSummary', { approved: count(data.accounts.approved), rejected: count(data.accounts.rejected) })}
                </p>
              </Section>
            }
          />
          </WidgetArea>
        </>
      )}
    </div>
  )
}
