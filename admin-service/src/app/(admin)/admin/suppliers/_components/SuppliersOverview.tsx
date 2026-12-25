'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { suppliersInsights } from './suppliers-insights'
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
import SuppliersOverviewSkeleton from './SuppliersOverviewSkeleton'
import { ListFilters, useFilterQuery } from '@/components/admin/kit/list-filters'
import { SUPPLIER_FIELDS, SUPPLIER_SEARCH } from '@/lib/filters/fields/suppliers'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

interface Data {
  kpis: OverviewKpi[]
  bucket: 'day' | 'week' | 'month'
  series: { label: string; received: number; raised: number }[]
  top_suppliers: {
    id: string
    name: string
    received: number
    grns: number
    on_time_rate: number | null
    lead_days: number | null
    payable: number
    open_pos: number
  }[]
  overdue_pos: {
    id: string
    po_number: string
    supplier_name: string | null
    expected_date: string
    days_late: number
    total_amount: number
  }[]
  attention: AttentionItem[]
}

export default function SuppliersOverview() {
  const t = useTranslations('admin.commerce')
  const { formatKpi, money, count } = useStoreKpiFormats()
  const insights = useMemo(() => suppliersInsights(t), [t])
  const series: SeriesDef[] = [
    { key: 'raised', label: t('suppliers.overview.series.raised'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'money', on: true },
    { key: 'received', label: t('suppliers.overview.series.received'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  ]
  const [period, setPeriod] = usePeriod()
  // Follows the Suppliers list's filters; the PeriodBar owns from / to.
  const filters = useFilterQuery(SUPPLIER_FIELDS, { omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/suppliers/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters entity="suppliers" fields={SUPPLIER_FIELDS} search={SUPPLIER_SEARCH} noun={t('suppliers.list.noun')} tab="overview" period />
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading || !data ? (
        !error && <SuppliersOverviewSkeleton />
      ) : (
        <>
          <WidgetArea area="suppliers.overview.kpis">
            {data.kpis.map(k => (
              <Kpi
                key={k.key}
                label={k.label}
                value={formatKpi(k.value, k.format)}
                delta={k.delta}
                invert={k.invert}
                sub={k.sub}
              />
            ))}
          </WidgetArea>
          <WidgetArea area="suppliers.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>
          <WidgetArea area="suppliers.overview.trend" kind="blocks" cols={1}>
          <Section title={t('suppliers.overview.purchasing')}>
            <TrendChart
              points={data.series}
              bucket={data.bucket}
              series={series}
              ariaLabel={t('suppliers.overview.chartLabel')}
            />
          </Section>
          </WidgetArea>
          <WidgetArea area="suppliers.overview.lists" kind="blocks" cols={3} className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <Section title={t('suppliers.overview.topSuppliers')}>
                <Table
                  rows={data.top_suppliers}
                  rowKey={r => r.id}
                  empty={t('suppliers.overview.noActivity')}
                  cols={[
                    {
                      key: 'name',
                      label: t('suppliers.overview.cols.supplier'),
                      wrap: true,
                      render: r => (
                        <Link
                          href={ap(`/admin/suppliers/${r.id}/view`)}
                          className="hover:text-accent-500 hover:underline"
                        >
                          {r.name}
                        </Link>
                      ),
                    },
                    {
                      key: 'recv',
                      label: t('suppliers.overview.cols.received'),
                      num: true,
                      render: r => money(r.received),
                      sort: r => r.received,
                    },
                    {
                      key: 'ontime',
                      label: t('suppliers.overview.cols.onTime'),
                      num: true,
                      render: r => pct(r.on_time_rate, 0),
                      sort: r => r.on_time_rate ?? -1,
                    },
                    {
                      key: 'lead',
                      label: t('suppliers.overview.cols.lead'),
                      hideUnder: 'md',
                      num: true,
                      render: r => (r.lead_days == null ? '-' : t('suppliers.overview.leadDays', { days: r.lead_days.toFixed(1) })),
                      sort: r => r.lead_days ?? -1,
                    },
                    {
                      key: 'open',
                      label: t('suppliers.overview.cols.openPos'),
                      hideUnder: 'md',
                      num: true,
                      render: r => count(r.open_pos),
                      sort: r => r.open_pos,
                    },
                    { key: 'pay', label: t('suppliers.overview.cols.payable'), num: true, render: r => money(r.payable), sort: r => r.payable },
                  ]}
                />
              </Section>
            </div>
            <Section title={t('suppliers.overview.latePos')}>
              {data.overdue_pos.length === 0 ? (
                <p className="text-sm text-foreground-muted">{t('suppliers.overview.noLate')}</p>
              ) : (
                <ul className="divide-y divide-border-default">
                  {data.overdue_pos.map(p => (
                    <li key={p.id}>
                      <Link
                        href={ap(`/admin/purchase-orders?tab=orders&po=${p.id}`)}
                        className="flex items-start justify-between gap-2 py-2 max-md:min-h-control text-sm hover:text-accent-500"
                      >
                        <span className="min-w-0">
                          <span className="block font-mono text-xs"><Ltr>{p.po_number}</Ltr></span>
                          <span className="block text-xs text-foreground-muted truncate" title={p.supplier_name || undefined}>{p.supplier_name || '-'}</span>
                        </span>
                        <Badge tone={p.days_late > 7 ? 'red' : 'amber'}>{t('suppliers.overview.daysLate', { days: p.days_late })}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
