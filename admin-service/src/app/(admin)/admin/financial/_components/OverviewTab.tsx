'use client'

// Finance Overview: KPIs with vs-previous deltas, cash flow trend, aging donuts and the
// needs-attention list. Shares `?from&to` with every other finance tab via useFinancePeriod.

import { ExportButton } from '@/components/admin/export/ExportButton'
import { PageInsights } from '@/components/admin/insights'
import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import { financeInsights } from './financial-insights'
import { payoutStatusLabel, type T } from './shared'
import Link from 'next/link'
import { Badge, Banner, Kpi, Section, pct, type Tone } from '@/components/admin/channels/ui'
import { MixDonutCard } from '@/components/admin/kit/charts'
import { useOverviewData } from '@/components/admin/overview/kit'
import { OverviewTabSkeleton } from './FinanceSkeletons'
import { delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import { MARKETPLACE_LABELS, MARKETPLACE_SOURCES, type MarketplaceSource } from '@/lib/marketplace/sources'
import {
  CashflowTrendCard,
  OutflowDonutCard,
  RevenueExpenseCard,
  TopPayablesCard,
  type OutflowSegment,
} from './OverviewCharts'
import {
  AgingDonutCard,
  FinancePeriodBar,
  useFinancePeriod,
  type FinanceBucket,
  type FinanceOverviewContract,
} from './finance'
import { SplitRow } from '@/components/admin/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

type Totals = {
  revenue: number; orders: number; refunds: number; net_sales: number; cogs: number
  gross_profit: number; gross_margin: number | null; inflow: number; supplier_payments: number
  refunds_out: number; outflow: number; net_cash: number; refunds_issued: number
  refunds_issued_count: number; gst_output: number | null; gst_itc: number | null
  gst_payable: number | null
}
type MixRow = { key: string; amount: number; count: number }
type AgingBucketRow = { key: string; label: string; amount: number; count: number }
type AttRow = Record<string, any>

interface Overview extends FinanceOverviewContract<Totals, MixRow> {
  by_method: MixRow[]
  by_channel: MixRow[]
  receivables: { total: number; count: number; aging: AgingBucketRow[] }
  payables: {
    total: number; count: number
    due_7d: number; due_7d_count: number
    overdue: number; overdue_count: number
    aging: AgingBucketRow[]
    top_suppliers: { name: string; amount: number; n: number }[]
  }
  cod: { awaiting_remittance: number; awaiting_remittance_count: number; in_transit: number; in_transit_count: number }
  attention: {
    receivables: AttRow[]; payables: AttRow[]; cod: AttRow[]
    refunds: AttRow[]; returns: AttRow[]; adjustments: AttRow[]; payouts: AttRow[]
    cod_stale_days: number
  }
  ai?: { amount: number; previous: number; calls: number }
}

const methodMeta = (t: T): Record<string, { label: string; color: string }> => ({
  online: { label: t('financial.method.online'), color: 'rgb(59 130 246)' },
  cod: { label: t('financial.method.cod'), color: 'rgb(234 179 8)' },
  marketplace: { label: t('financial.col.marketplace'), color: 'rgb(249 115 22)' },
  upi: { label: t('financial.method.upiQr'), color: 'rgb(16 185 129)' },
  credit: { label: t('financial.method.credit'), color: 'rgb(168 85 247)' },
  cash: { label: t('financial.payMethod.cash'), color: 'rgb(100 116 139)' },
  card: { label: t('financial.method.card'), color: 'rgb(236 72 153)' },
})
const MARKETPLACE_COLOR: Record<MarketplaceSource, string> = {
  amazon: 'rgb(249 115 22)',
  myntra: 'rgb(219 39 119)',
  ajio: 'rgb(202 138 4)',
  flipkart: 'rgb(37 99 235)',
}
const channelMeta = (t: T): Record<string, { label: string; color: string }> => ({
  website: { label: t('financial.method.website'), color: 'rgb(59 130 246)' },
  ...Object.fromEntries(MARKETPLACE_SOURCES.map(s => [s, { label: MARKETPLACE_LABELS[s], color: MARKETPLACE_COLOR[s] }])),
  store: { label: t('financial.method.storePos'), color: 'rgb(16 185 129)' },
  b2b: { label: 'B2B', color: 'rgb(168 85 247)' },
})
const AGING_ROW: Record<string, string> = {
  current: 'rgb(16 185 129)',
  d1_30: 'rgb(132 204 22)',
  d31_60: 'rgb(245 158 11)',
  d61_90: 'rgb(249 115 22)',
  d90_plus: 'rgb(239 68 68)',
}
const FALLBACK = 'rgb(148 163 184)'
const orderHref = (id: string) => `/admin/orders/${id}/view`
const payableHref = (id: string) => `/admin/financial/payables/${id}`
const customer = (r: AttRow) => (r.customer_name ? ` · ${r.customer_name}` : '')
const toSegments = (mix: MixRow[], labels: Record<string, { label: string; color: string }>): OutflowSegment[] =>
  mix.filter(m => m.amount > 0).map(m => ({ label: labels[m.key]?.label ?? m.key, value: m.amount, color: labels[m.key]?.color ?? FALLBACK }))
const toAgingRows = (aging: AgingBucketRow[]) =>
  aging.filter(b => b.amount > 0).map(b => ({ label: b.label, value: b.amount, color: AGING_ROW[b.key] }))

export function OverviewTab() {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const formatters = useStoreFormatters()
  const currency = useStoreConfig().region?.currency || DEFAULT_CURRENCY
  const insights = useMemo(
    () => financeInsights(t, currency, india ? undefined : n => formatters.money(n, { fractionDigits: 0 })),
    [t, currency, india, formatters]
  )
  const { range } = useFinancePeriod('30d')
  const { data, error, loading, reload } = useOverviewData<Overview>(
    `/api/admin/financial/overview?from=${range.from}&to=${range.to}`
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<><PageInsights config={insights} /><ExportButton exportKey="financial.overview" range={range} /></>} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <OverviewTabSkeleton /> : data && <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: Overview }) {
  const t = useTranslations('admin.commerce')
  const { money, count } = useStoreKpiFormats()
  const india = useStoreIsIndia()
  const c = d.current
  const p = d.previous
  const bucket = d.bucket as FinanceBucket
  const over30 = d.receivables.aging.filter(b => b.key !== 'current' && b.key !== 'd1_30').reduce((s, b) => s + b.amount, 0)
  const outflow: OutflowSegment[] = [
    { label: t('financial.overview.supplierPoPayments'), value: c.supplier_payments, color: 'rgb(239 68 68)' },
    { label: t('financial.col.refunds'), value: c.refunds_out, color: 'rgb(234 179 8)' },
  ].filter(s => s.value > 0)
  const trend = d.series ?? []
  const hasTrend = trend.some(s => Number(s.revenue) || Number(s.cash_out) || Number(s.cogs))

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.overview.kpis">
        <Kpi label={t('financial.kpi.netSales')} value={money(c.net_sales)} delta={delta(c.net_sales, p.net_sales)} sub={t('financial.overview.salesReversed', { orders: count(c.orders), amount: money(c.refunds) })} highlight />
        <Kpi label={t('financial.kpi.grossMargin')} value={c.gross_margin == null ? '-' : pct(c.gross_margin)} delta={c.gross_margin == null ? null : delta(c.gross_profit, p.gross_profit)} sub={c.gross_margin == null ? t('financial.overview.noCostPrices') : t('financial.overview.grossProfitAmount', { amount: money(c.gross_profit) })} />
        <Kpi label={t('financial.kpi.inflow')} value={money(c.inflow)} delta={delta(c.inflow, p.inflow)} sub={t('financial.overview.paidSales')} />
        <Kpi label={t('financial.kpi.outflow')} value={money(c.outflow)} delta={delta(c.outflow, p.outflow)} invert sub={t('financial.overview.supplierAndRefunds')} />
        <Kpi label={t('financial.kpi.netCash')} value={money(c.net_cash)} delta={delta(c.net_cash, p.net_cash)} sub={c.net_cash < 0 ? t('financial.overview.moreWentOut') : undefined} />
        <Kpi label={t('financial.kpi.refundsIssued')} value={money(c.refunds_issued)} delta={delta(c.refunds_issued, p.refunds_issued)} invert sub={t('financial.overview.refundedCount', { count: count(c.refunds_issued_count) })} />
        {india && c.gst_payable != null && (
          <Kpi label={t('financial.kpi.gstPayable')} value={money(c.gst_payable)} delta={delta(c.gst_payable, p.gst_payable ?? 0)} invert sub={t('financial.overview.outputLessItc', { output: money(c.gst_output), itc: money(c.gst_itc) })} />
        )}
        {d.ai && (
          <Kpi label={t('financial.kpi.aiSpend')} value={india ? money(d.ai.amount) : formatPlatformMoney(d.ai.amount, { fractionDigits: 0 })} delta={delta(d.ai.amount, d.ai.previous)} invert sub={t('financial.overview.callCount', { count: count(d.ai.calls) })} />
        )}
        <Kpi label={t('financial.tabs.receivables')} value={money(d.receivables.total)} sub={t('financial.overview.unpaidOver30', { count: count(d.receivables.count), amount: money(over30) })} href={ap('/admin/financial?tab=receivables')} />
        <Kpi label={t('financial.kpi.payablesDue7')} value={money(d.payables.due_7d)} sub={d.payables.overdue > 0 ? t('financial.overview.amountOverdue', { amount: money(d.payables.overdue) }) : t('financial.overview.amountOpen', { amount: money(d.payables.total) })} href={ap('/admin/financial?tab=payables')} />
        {india && <Kpi label={t('financial.kpi.codAwaiting')} value={money(d.cod.awaiting_remittance)} sub={t('financial.overview.deliveredCount', { count: count(d.cod.awaiting_remittance_count) })} href={ap('/admin/financial?tab=cod_remittance')} />}
      </WidgetArea>

      <WidgetArea area="financial.overview.attention" kind="blocks" cols={1}>
      <NeedsAttention d={d} />
      </WidgetArea>

      <WidgetArea area="financial.overview.trend" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          hasTrend ? (
            <CashflowTrendCard data={trend} granularity={bucket} />
          ) : (
            <Section title={t('financial.section.cashFlow')}>
              <p className="text-sm text-foreground-muted py-8 text-center">{t('financial.overview.noSalesOrPayments')}</p>
            </Section>
          )
        }
        narrow={
          outflow.length ? (
            <OutflowDonutCard segments={outflow} total={money(c.outflow)} />
          ) : (
            <MixDonutCard title={t('financial.section.outflowComposition')} segments={[]} total="" totalLabel="" />
          )
        }
      />
      </WidgetArea>

      <WidgetArea area="financial.overview.aging" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <AgingDonutCard title={t('financial.section.receivablesAging')} hint={t('financial.overview.daysSinceInvoiceHint')} rows={toAgingRows(d.receivables.aging)} total={money(d.receivables.total)} centerLabel={t('financial.overview.unpaidCount', { count: count(d.receivables.count) })} />
        <AgingDonutCard title={t('financial.section.payablesAging')} hint={t('financial.overview.daysPastDue')} rows={toAgingRows(d.payables.aging)} total={money(d.payables.total)} centerLabel={t('financial.overview.openCount', { count: count(d.payables.count) })} />
      </WidgetArea>

      <WidgetArea area="financial.overview.charts" kind="blocks" cols={3} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        <MixDonutCard title={t('financial.section.salesByMethod')} segments={toSegments(d.by_method, methodMeta(t))} total={money(c.revenue)} totalLabel={t('financial.overview.paidSales')} />
        <MixDonutCard title={t('financial.section.salesByChannel')} segments={toSegments(d.by_channel, channelMeta(t))} total={money(c.revenue)} totalLabel={t('financial.overview.paidSales')} />
        <RevenueExpenseCard data={trend} granularity={bucket} />
      </WidgetArea>

      {d.payables.top_suppliers.length > 0 && (
        <WidgetArea area="financial.overview.top_payables" kind="blocks" cols={1}>
        <TopPayablesCard items={d.payables.top_suppliers.map(s => ({ name: s.name || t('financial.overview.unknownSupplier'), value: s.amount, sub: money(s.amount) }))} />
        </WidgetArea>
      )}
    </div>
  )
}

type AttItem = { key: string; primary: string; secondary: string; amount?: number; href: string }
type AttGroup = { key: string; title: string; tone: Tone; href: string; action: string; items: AttItem[] }

function NeedsAttention({ d }: { d: Overview }) {
  const t = useTranslations('admin.commerce')
  const { money } = useStoreKpiFormats()
  const a = d.attention
  const red: Tone = 'red'
  const amber: Tone = 'amber'
  const groups: AttGroup[] = [
    { key: 'rec', title: t('financial.attention.overdueReceivables'), tone: red, href: '/admin/financial?tab=receivables', action: t('financial.tabs.receivables'),
      items: a.receivables.map(r => ({ key: r.id, primary: `${r.customer_name} · ${r.order_number}`, secondary: t('financial.attention.sinceInvoice', { count: r.days }), amount: r.amount, href: orderHref(r.id) })) },
    { key: 'pay', title: t('financial.attention.supplierBills'), tone: amber, href: '/admin/financial?tab=payables', action: t('financial.tabs.payables'),
      items: a.payables.map(r => ({ key: r.id, primary: `${r.supplier_name} · ${r.expense_number}`, secondary: r.days > 0 ? t('financial.attention.daysOverdue', { count: r.days }) : t('financial.attention.dueOn', { date: String(r.due_date) }), amount: r.amount, href: payableHref(r.id) })) },
    { key: 'cod', title: t('financial.attention.codStale', { days: a.cod_stale_days }), tone: amber, href: '/admin/financial?tab=cod_remittance', action: t('financial.attention.codRemittance'),
      items: a.cod.map(r => ({ key: r.id, primary: `${r.order_number}${customer(r)}`, secondary: t('financial.attention.deliveredAgo', { count: r.days }), amount: r.amount, href: orderHref(r.id) })) },
    { key: 'refund', title: t('financial.attention.notRefunded'), tone: red, href: '/admin/orders', action: t('financial.col.orders'), items: [
      ...a.refunds.map(r => ({ key: `o${r.id}`, primary: `${r.order_number}${customer(r)}`, secondary: r.status === 'returned' ? t('financial.attention.returnedStillPaid', { count: r.days }) : t('financial.attention.cancelledStillPaid', { count: r.days }), amount: r.amount, href: orderHref(r.id) })),
      ...a.returns.map(r => ({ key: `r${r.id}`, primary: `${r.order_number ?? t('financial.attention.returnLabel')}${customer(r)}`, secondary: t('financial.attention.returnPending', { count: r.days }), amount: r.amount || undefined, href: r.order_id ? orderHref(r.order_id) : '/admin/returns' })),
      ...a.adjustments.map(r => ({ key: `a${r.id}`, primary: r.order_number, secondary: t('financial.attention.adjustmentPending', { count: r.days }), amount: r.amount, href: orderHref(r.order_id) })),
    ] },
    { key: 'payout', title: t('financial.attention.failedPayouts'), tone: red, href: '/admin/financial?tab=payables', action: t('financial.tabs.payables'),
      items: a.payouts.map(r => ({ key: r.id, primary: `${r.supplier_name} · ${r.expense_number}`, secondary: t('financial.attention.payoutStatus', { status: payoutStatusLabel(t, r.payout_status) }), amount: r.amount, href: payableHref(r.expense_id) })) },
  ].filter(g => g.items.length > 0)

  if (!groups.length) return <Banner ok>{t('financial.attention.nothing')}</Banner>

  return (
    <Section title={t('financial.section.needsAttention')}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {groups.map(g => (
          <div key={g.key} className="rounded-lg border border-border-default p-3 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-2">
              <p className="text-sm font-medium text-foreground flex items-center gap-2 min-w-0">
                <Badge tone={g.tone}>{g.items.length}</Badge>
                <span className="truncate" title={g.title}>{g.title}</span>
              </p>
              <Link href={ap(g.href)} className="text-xs text-accent-500 hover:underline shrink-0">{g.action}</Link>
            </div>
            <ul className="divide-y divide-border-default/60">
              {g.items.map(it => (
                <li key={it.key}>
                  <Link href={ap(it.href)} className="flex items-center gap-3 py-2 max-md:min-h-control hover:bg-surface-secondary rounded px-1 -mx-1">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-foreground truncate" title={it.primary}>{it.primary}</p>
                      <p className="text-xs text-foreground-muted">{it.secondary}</p>
                    </div>
                    {it.amount != null && <span className="text-sm font-medium tabular-nums text-foreground">{money(it.amount)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  )
}
