'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { PageInsights } from '@/components/admin/insights'
import { purchaseOrdersInsights } from './purchase-orders-insights'
import { useSearchParams } from 'next/navigation'
import { PO_ALIASES, PO_FIELDS, PO_SEARCH } from '@jeffi/list-filters/fields'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { MAX_SPAN_DAYS } from '@/lib/overview/period'
import {
  usePeriod,
  PeriodBar,
  useOverviewData,
  AttentionList,
  type AttentionItem,
} from '@/components/admin/overview/kit'
import { Kpi, Section, Badge, btnGhost } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { TrendChart, DonutSplit, RankedBars, type SeriesDef } from '@/components/admin/dashboard/Charts'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import type { OverviewKpi } from '@/lib/overviews/ops-kpi'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import type { OpenPo, ReorderGroup } from '@/lib/overviews/purchase-orders'
import { ap } from '@/lib/shared/admin-path'
import PurchaseOrdersOverviewSkeleton from './PurchaseOrdersOverviewSkeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

interface Data {
  kpis: OverviewKpi[]
  bucket: 'day' | 'week' | 'month'
  series: { label: string; raised: number; received: number }[]
  by_status: { status: string; count: number; value: number }[]
  top_suppliers: { id: string; name: string; value: number; pos: number }[]
  overdue: OpenPo[]
  partial: OpenPo[]
  reorder: ReorderGroup[]
  attention: AttentionItem[]
}

const STATUS_COLOR: Record<string, string> = {
  draft: 'rgb(148 163 184)',
  sent: 'rgb(59 130 246)',
  partial: 'rgb(234 179 8)',
}

const poHref = (id: string) => ap(`/admin/purchase-orders?tab=orders&po=${id}`)

function draftHref(g: ReorderGroup) {
  const lines = g.lines
    .map(l => `${l.product_id}:${l.variant_id || ''}:${l.sub_variant_id || ''}:${l.suggestedQty}`)
    .join(',')
  const q = new URLSearchParams({ lines })
  if (g.supplier_id) q.set('supplier', g.supplier_id)
  return ap(`/admin/purchase-orders/new?${q}`)
}

export default function PurchaseOrdersOverview() {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const { formatKpi, money, count } = useStoreKpiFormats()
  const insights = useMemo(() => purchaseOrdersInsights(t), [t])
  const series: SeriesDef[] = [
    { key: 'raised', label: t('purchaseOrders.overview.series.raised'), color: 'rgb(59 130 246)', kind: 'bar', axis: 'money', on: true },
    { key: 'received', label: t('purchaseOrders.overview.series.received'), color: 'rgb(16 185 129)', kind: 'line', axis: 'money', on: true },
  ]
  const statusLabels: Record<string, string> = {
    draft: t('purchaseOrders.status.draft'),
    sent: t('purchaseOrders.status.sent'),
    partial: t('purchaseOrders.status.partial'),
  }
  const [period, setPeriod] = usePeriod()
  const sp = useSearchParams()
  // KPIs and charts follow the list's filters; the PeriodBar owns from / to (the order date).
  const filters = useFilterQuery(PO_FIELDS, { aliases: PO_ALIASES, omit: ['from', 'to'] })
  const { data, error, loading, reload } = useOverviewData<Data>(
    `/api/admin/purchase-orders/overview?from=${period.from}&to=${period.to}${filters ? `&${filters}` : ''}`
  )
  const clamped = !!sp.get('from') && sp.get('from') !== period.from

  return (
    <div className="space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={reload} busy={loading} actions={<PageInsights config={insights} />} />
      <ListFilters
        entity="purchase-orders"
        fields={PO_FIELDS}
        aliases={PO_ALIASES}
        search={PO_SEARCH}
        period
        noun={t('purchaseOrders.noun')}
        tab="overview"
      />
      {clamped && (
        <p className="text-xs text-foreground-muted">
          {t('purchaseOrders.overview.clamped', { max: MAX_SPAN_DAYS, from: period.from, to: period.to })}
        </p>
      )}
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {loading || !data ? (
        !error && <PurchaseOrdersOverviewSkeleton />
      ) : (
        <>
          <WidgetArea area="purchase_orders.overview.kpis">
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
          <WidgetArea area="purchase_orders.overview.attention" kind="blocks" cols={1}>
          <AttentionList items={data.attention.map(a => ({ ...a, href: a.href && ap(a.href) }))} />
          </WidgetArea>
          <WidgetArea area="purchase_orders.overview.trend" kind="blocks" cols={1}>
          <Section title={t('purchaseOrders.overview.raisedVsReceived')}>
            <TrendChart
              points={data.series}
              bucket={data.bucket}
              series={series}
              ariaLabel={t('purchaseOrders.overview.chartLabel')}
            />
          </Section>
          </WidgetArea>
          <WidgetArea area="purchase_orders.overview.charts" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Section title={t('purchaseOrders.overview.openByStatus')}>
              {data.by_status.every(s => !s.count) ? (
                <p className="text-sm text-foreground-muted">{t('purchaseOrders.overview.noOpen')}</p>
              ) : (
                <DonutSplit
                  segments={data.by_status.map(s => ({
                    label: t('purchaseOrders.overview.donut', {
                      status: statusLabels[s.status] ?? `${s.status[0].toUpperCase()}${s.status.slice(1)}`,
                      count: count(s.count),
                      value: money(s.value),
                    }),
                    value: s.value,
                    color: STATUS_COLOR[s.status],
                  }))}
                  centerValue={money(data.by_status.reduce((a, s) => a + s.value, 0))}
                  centerLabel={t('purchaseOrders.overview.openValue')}
                />
              )}
            </Section>
            <Section title={t('purchaseOrders.overview.topBySpend')}>
              <RankedBars
                items={data.top_suppliers.map(s => ({
                  name: s.name,
                  value: s.value,
                  sub: t('purchaseOrders.overview.spend', { value: money(s.value), count: Number(s.pos), shown: count(s.pos) }),
                }))}
              />
            </Section>
          </WidgetArea>
          <WidgetArea area="purchase_orders.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Section title={t('purchaseOrders.overview.overdueTitle')}>
              {data.overdue.length === 0 ? (
                <p className="text-sm text-foreground-muted">{t('purchaseOrders.overview.noOverdue')}</p>
              ) : (
                <ul className="divide-y divide-border-default">
                  {data.overdue.map(p => (
                    <li key={p.id}>
                      <Link
                        href={poHref(p.id)}
                        className="flex items-start justify-between gap-2 py-2 max-md:min-h-control text-sm hover:text-accent-500"
                      >
                        <span className="min-w-0">
                          <span className="block font-mono text-xs"><Ltr>{p.po_number}</Ltr></span>
                          <span className="block text-xs text-foreground-muted truncate" title={`${p.supplier_name || '-'} · ${money(p.total_amount)}`}>
                            {p.supplier_name || '-'} · {money(p.total_amount)}
                          </span>
                        </span>
                        <Badge tone={p.days_late > 7 ? 'red' : 'amber'}>{t('purchaseOrders.overview.daysLate', { days: p.days_late })}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title={t('purchaseOrders.overview.partialTitle')}>
              {data.partial.length === 0 ? (
                <p className="text-sm text-foreground-muted">{t('purchaseOrders.overview.noPartial')}</p>
              ) : (
                <ul className="divide-y divide-border-default">
                  {data.partial.map(p => {
                    const pct = Math.round(p.received_share * 100)
                    const supplier = p.supplier_name || '-'
                    const delivery = p.last_grn ? t('purchaseOrders.overview.lastDelivery', { name: supplier, date: p.last_grn }) : supplier
                    return (
                      <li key={p.id}>
                        <Link href={poHref(p.id)} className="block py-2 max-md:min-h-control text-sm hover:text-accent-500">
                          <span className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs"><Ltr>{p.po_number}</Ltr></span>
                            <span className="text-xs text-foreground-muted">{t('purchaseOrders.overview.pctReceived', { pct })}</span>
                          </span>
                          <span className="block text-xs text-foreground-muted truncate" title={delivery}>
                            {delivery}
                          </span>
                          <span className="mt-1 block h-1.5 rounded-full bg-surface-secondary overflow-hidden">
                            <span className="block h-full bg-amber-500 rounded-full" style={{ width: `${pct}%` }} />
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Section>
          </WidgetArea>
          <WidgetArea area="purchase_orders.overview.reorder" kind="blocks" cols={1}>
          <Section title={t('purchaseOrders.overview.reorderTitle')}>
            {data.reorder.length === 0 ? (
              <p className="text-sm text-foreground-muted">
                {t('purchaseOrders.overview.nothingLow')}
              </p>
            ) : (
              <div className="space-y-5 max-md:space-y-4">
                <p className="text-xs text-foreground-muted">
                  {t('purchaseOrders.overview.reorderHint')}
                </p>
                {data.reorder.map(g => (
                  <div key={g.supplier_id || 'none'} className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-foreground">
                        {g.supplier_name || t('purchaseOrders.overview.noSupplier')}
                        <span className="ms-2 text-xs font-normal text-foreground-muted">
                          {g.value > 0
                            ? india
                              ? t('purchaseOrders.overview.itemsApprox', { count: g.lines.length, shown: count(g.lines.length), value: money(g.value) })
                              : t('purchaseOrders.abroad.itemsApprox', { count: g.lines.length, shown: count(g.lines.length), value: money(g.value) })
                            : t('purchaseOrders.overview.items', { count: g.lines.length, shown: count(g.lines.length) })}
                        </span>
                      </p>
                      <RequireWrite scope="inventory">
                        <Link href={draftHref(g)} className={btnGhost}>
                          {t('purchaseOrders.overview.draftPo')}
                        </Link>
                      </RequireWrite>
                    </div>
                    <Table
                      rows={g.lines}
                      rowKey={l => `${l.product_id}:${l.variant_id || ''}:${l.sub_variant_id || ''}`}
                      cols={[
                        {
                          key: 'item',
                          label: t('purchaseOrders.overview.cols.item'),
                          wrap: true,
                          render: l => (
                            <span>
                              {l.name}
                              {l.leaf_name && <span className="text-foreground-muted"> / {l.leaf_name}</span>}
                              {l.sku && <span className="block font-mono text-xs text-foreground-muted"><Ltr>{l.sku}</Ltr></span>}
                            </span>
                          ),
                        },
                        { key: 'qty', label: t('purchaseOrders.overview.cols.onHand'), num: true, render: l => count(l.qty), sort: l => l.qty },
                        { key: 'in', label: t('purchaseOrders.overview.cols.onOrder'), num: true, render: l => count(l.inbound), sort: l => l.inbound },
                        {
                          key: 'cover',
                          label: t('purchaseOrders.overview.cols.cover'),
                          num: true,
                          render: l => t('purchaseOrders.overview.coverDays', { days: l.daysOfCover.toFixed(0) }),
                          sort: l => l.daysOfCover,
                        },
                        {
                          key: 'sugg',
                          label: t('purchaseOrders.overview.cols.suggested'),
                          num: true,
                          render: l => count(l.suggestedQty),
                          sort: l => l.suggestedQty,
                        },
                      ]}
                    />
                  </div>
                ))}
              </div>
            )}
          </Section>
          </WidgetArea>
        </>
      )}
    </div>
  )
}
