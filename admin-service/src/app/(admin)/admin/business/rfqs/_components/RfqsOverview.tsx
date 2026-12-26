'use client'

import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { rfqsInsights } from './rfqs-insights'
import Link from 'next/link'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi, Section, Table, Badge, pct } from '@/components/admin/channels/ui'
import { TrendChart, type SeriesDef } from '@/components/admin/dashboard/Charts'
import type { OverviewKpi } from '@/lib/overviews/ops-kpi'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { ap } from '@/lib/shared/admin-path'
import { ListFilters, useFilterQuery, SplitRow } from '@/components/admin/kit'
import { RFQ_FIELDS, RFQ_SEARCH } from '@/lib/filters/fields/business-rfqs'
import RfqsOverviewSkeleton from './RfqsOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Totals {
  received: number
  converted: number
  won: number
  quoted_value: number
  won_value: number
  conversion_rate: number | null
}
interface Data {
  kpis: OverviewKpi[]
  bucket: 'day' | 'week' | 'month'
  series: { label: string; received: number; converted: number }[]
  by_status: { status: string; count: number }[]
  top_customers: ({ user_id: string; name: string } & Totals)[]
  awaiting: {
    id: string
    rfq_number: string
    status: string
    company_name: string | null
    waiting_hours: number | null
  }[]
  attention: AttentionItem[]
}

const SERIES: Omit<SeriesDef, 'label'>[] = [
  { key: 'received', color: 'rgb(59 130 246)', kind: 'bar', axis: 'count', on: true },
  { key: 'converted', color: 'rgb(16 185 129)', kind: 'line', axis: 'count', on: true },
]

// i18n-keys: admin.customers.business.rfqs.overview.status.*
// i18n-keys: admin.customers.business.rfqs.kpi.*
export default function RfqsOverview() {
  const { formatKpi, money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.customers')
  const series: SeriesDef[] = SERIES.map(s => ({ ...s, label: s.key === 'received' ? t('business.rfqs.overview.received') : t('business.col.converted') }))
  const statusLabel = (status: string) => (t.has(`business.rfqs.overview.status.${status}`) ? t(`business.rfqs.overview.status.${status}`) : status)
  const waited = (h: number | null) =>
    h == null ? '-' : h < 24 ? t('business.rfqs.overview.waitedHours', { n: Math.round(h) }) : t('business.rfqs.overview.waitedDays', { n: Math.floor(h / 24) })
  const [period, setPeriod] = usePeriod()
  // KPIs and charts follow the RFQ list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(RFQ_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/business/rfqs/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  // A status row opens the list with these filters and that status.
  const statusHref = (status: string) => {
    const p = new URLSearchParams(filters)
    p.set('tab', 'list')
    p.set('status', status)
    return ap(`/admin/business/rfqs?${p}`)
  }

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={rfqsInsights(t)} />} />
      <ListFilters entity="business_rfqs" fields={RFQ_FIELDS} search={RFQ_SEARCH} period noun={t('business.rfqs.noun')} tab="overview" exportable />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading || !data ? (
        !error && <RfqsOverviewSkeleton />
      ) : (
        <>
          <WidgetArea area="business.rfqs.overview.kpis">
            {data.kpis.map(k => (
              <Kpi
                key={k.key}
                label={t.has(`business.rfqs.kpi.${k.key}`) ? t(`business.rfqs.kpi.${k.key}`) : k.label}
                value={formatKpi(k.value, k.format)}
                delta={k.delta}
                invert={k.invert}
                sub={k.sub}
              />
            ))}
          </WidgetArea>
          <WidgetArea area="business.rfqs.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>
          <WidgetArea area="business.rfqs.overview.charts" kind="blocks" cols={1}>
          <SplitRow
            scroll="narrow"
            wide={
              <Section title={t('business.rfqs.overview.chartTitle')}>
                <TrendChart
                  points={data.series}
                  bucket={data.bucket}
                  series={series}
                  ariaLabel={t('business.rfqs.overview.chartTitle')}
                />
              </Section>
            }
            narrow={
              <Section title={t('business.rfqs.overview.byStatus')}>
                {data.by_status.length === 0 ? (
                  <p className="text-sm text-foreground-muted">{t('business.rfqs.overview.none')}</p>
                ) : (
                  <ul className="space-y-2">
                    {data.by_status.map(s => (
                      <li key={s.status}>
                        <Link
                          href={statusHref(s.status)}
                          className="flex items-center justify-between text-sm hover:text-accent-500 max-md:min-h-control"
                        >
                          <span>{statusLabel(s.status)}</span>
                          <span className="tabular-nums">{count(s.count)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            }
          />
          </WidgetArea>
          <WidgetArea area="business.rfqs.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Section title={t('business.topCustomers')}>
              <Table
                rows={data.top_customers}
                rowKey={r => r.user_id}
                empty={t('business.rfqs.overview.noPeriod')}
                cols={[
                  { key: 'name', label: t('business.col.customer'), wrap: true, render: r => r.name },
                  { key: 'received', label: t('business.col.rfqs'), num: true, hideUnder: 'sm', render: r => count(r.received), sort: r => r.received },
                  {
                    key: 'conv',
                    label: t('business.col.converted'),
                    hideUnder: 'sm',
                    num: true,
                    render: r => pct(r.conversion_rate),
                    sort: r => r.conversion_rate ?? 0,
                  },
                  {
                    key: 'quoted',
                    label: t('business.col.quoted'),
                    hideUnder: 'sm',
                    num: true,
                    render: r => money(r.quoted_value),
                    sort: r => r.quoted_value,
                  },
                  { key: 'won', label: t('business.col.won'), num: true, render: r => money(r.won_value), sort: r => r.won_value },
                ]}
              />
            </Section>
            <Section title={t('business.rfqs.overview.waiting')}>
              <Table
                rows={data.awaiting}
                rowKey={r => r.id}
                empty={t('business.rfqs.overview.allReplied')}
                cols={[
                  {
                    key: 'rfq',
                    label: t('business.col.rfq'),
                    render: r => (
                      <Link
                        href={ap(`/admin/business/rfqs/${r.id}/view`)}
                        className="font-mono text-xs hover:text-accent-500 hover:underline"
                      >
                        {r.rfq_number}
                      </Link>
                    ),
                  },
                  { key: 'company', label: t('business.col.company'), hideUnder: 'sm', wrap: true, render: r => r.company_name || '-' },
                  {
                    key: 'status',
                    label: t('business.col.status'),
                    render: r => <Badge tone="amber">{statusLabel(r.status)}</Badge>,
                  },
                  {
                    key: 'wait',
                    label: t('business.col.waiting'),
                    num: true,
                    render: r => waited(r.waiting_hours),
                    sort: r => r.waiting_hours ?? 0,
                  },
                ]}
              />
            </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
