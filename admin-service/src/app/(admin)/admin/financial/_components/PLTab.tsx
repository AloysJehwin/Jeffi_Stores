'use client'

// P&L tab rebuilt on the AiCostsTab pattern: shared ?from&to range (default FY), kit KPIs with
// delta vs the previous FY, trend + donut row, and a monthly table whose rows deep-link to
// ?month=YYYY-MM for an inline detail view (replaces the former modal).

import { ExportButton } from '@/components/admin/export/ExportButton'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Banner, Kpi, Section, type Col } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { PLTabSkeleton } from './FinanceSkeletons'
import { KeyedTrendCard, MixDonutCard, type TrendPoint } from '@/components/admin/kit/charts'
import { delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import { FinancePeriodBar, useFinancePeriod, type FinanceBucket, type FinanceRange } from './finance'
import type { PLMonth, PLTotals } from '@/lib/payments/financial'
import { SplitRow } from '@/components/admin/kit'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

type SourceRow = { key: string; label: string; revenue: number }
// Mirrors FinanceOverviewContract<PLTotals, PLMonth>, but by_dim2 carries source rows (not PLMonth).
type PL = {
  range: FinanceRange
  previous_range: FinanceRange
  bucket: FinanceBucket
  current: PLTotals
  previous: PLTotals
  series?: TrendPoint[]
  by_dim?: PLMonth[]
  by_dim2?: SourceRow[]
}

const metricLabels = (t: T): Record<string, string> => ({ revenue: t('financial.kpi.revenue'), cogs: t('financial.kpi.cogs'), gross_profit: t('financial.kpi.grossProfit') })
const SOURCE_COLOR: Record<string, string> = {
  online: 'rgb(59 130 246)',
  business: 'rgb(168 85 247)',
  cash_sale: 'rgb(16 185 129)',
  marketplace: 'rgb(219 39 119)',
  offline: 'rgb(249 115 22)',
}
const SOURCE_FALLBACK = 'rgb(148 163 184)'

// A calendar day reads the same in every time zone.
const monthStart = (m: string) => `${m.slice(0, 7)}-01`

function monthRange(m: string): { from: string; to: string } {
  const y = +m.slice(0, 4)
  const mo = +m.slice(5, 7)
  const last = new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10)
  return { from: `${m.slice(0, 7)}-01`, to: last }
}

export function PLTab() {
  const sp = useSearchParams()
  const month = sp.get('month')
  const { range } = useFinancePeriod('fy')
  const { data, error, loading, reload } = useOverviewData<PL>(
    `/api/admin/financial/pl?from=${range.from}&to=${range.to}`
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar onRefresh={reload} busy={loading} defaultPreset="fy" actions={<ExportButton exportKey="financial.pl" range={range} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? (
        <PLTabSkeleton />
      ) : data ? (
        month ? <MonthDetail d={data} month={month} /> : <Body d={data} />
      ) : null}
    </div>
  )
}

function Body({ d }: { d: PL }) {
  const t = useTranslations('admin.commerce')
  const { money, count } = useStoreKpiFormats()
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const monthShort = (m: string) => f.date(monthStart(m), { month: 'short', year: 'numeric' })
  const c = d.current
  const p = d.previous
  const monthly = d.by_dim ?? []
  const sources = d.by_dim2 ?? []
  const rowHref = (m: string) =>
    ap(`/admin/financial?tab=pl&from=${d.range.from}&to=${d.range.to}&month=${m}`)

  const cols: Col<PLMonth>[] = [
    {
      key: 'month',
      label: t('financial.col.month'),
      sort: m => m.month,
      render: m => (
        <Link href={rowHref(m.month)} className="font-medium text-foreground hover:text-accent-500">
          {monthShort(m.month)}
        </Link>
      ),
    },
    { key: 'revenue', label: t('financial.col.revenue'), num: true, sort: m => m.revenue, render: m => money(m.revenue) },
    { key: 'refunds', label: t('financial.col.refunds'), num: true, sort: m => m.refunds, render: m => money(m.refunds) },
    { key: 'net', label: t('financial.col.netRev'), num: true, sort: m => m.net_revenue, render: m => money(m.net_revenue) },
    { key: 'cogs', label: t('financial.col.cogs'), num: true, sort: m => m.cogs, render: m => money(m.cogs) },
    { key: 'gross', label: t('financial.col.grossProfit'), num: true, sort: m => m.gross_profit, render: m => money(m.gross_profit) },
    { key: 'margin', label: t('financial.col.margin'), num: true, sort: m => m.gross_margin_pct, render: m => `${m.gross_margin_pct}%` },
    {
      key: 'opex',
      label: t('financial.col.opExp'),
      num: true,
      sort: m => m.operating_expenses,
      render: m => money(m.operating_expenses),
    },
    {
      key: 'op',
      label: t('financial.col.opProfit'),
      num: true,
      sort: m => m.operating_profit,
      render: m => (
        <span className={m.operating_profit < 0 ? 'text-red-500' : 'text-foreground'}>
          {money(m.operating_profit)}
        </span>
      ),
    },
    { key: 'orders', label: t('financial.col.orders'), num: true, sort: m => m.order_count, render: m => count(m.order_count) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.pl.kpis" period={d.range}>
        <Kpi
          label={t('financial.kpi.revenue')}
          value={money(c.revenue)}
          delta={delta(c.revenue, p.revenue)}
          sub={t('financial.counts.orders', { count: count(c.order_count) })}
          highlight
        />
        <Kpi
          label={t('financial.kpi.netRevenue')}
          value={money(c.net_revenue)}
          delta={delta(c.net_revenue, p.net_revenue)}
          sub={t('financial.pl.reversed', { amount: money(c.refunds) })}
        />
        <Kpi label={t('financial.kpi.cogs')} value={money(c.cogs)} delta={delta(c.cogs, p.cogs)} invert />
        <Kpi
          label={t('financial.kpi.grossProfit')}
          value={money(c.gross_profit)}
          delta={delta(c.gross_profit, p.gross_profit)}
          sub={t('financial.pl.marginSub', { margin: c.gross_margin_pct })}
        />
        <Kpi
          label={t('financial.kpi.opExpenses')}
          value={money(c.operating_expenses)}
          delta={delta(c.operating_expenses, p.operating_expenses)}
          invert
          sub={t('suppliers.detail.tabs.bills')}
        />
        <Kpi
          label={t('financial.kpi.opProfit')}
          value={money(c.operating_profit)}
          delta={delta(c.operating_profit, p.operating_profit)}
        />
        {(india || c.tax_collected > 0) && (
          <Kpi
            label={india ? t('financial.kpi.gstCollected') : t('invoices.abroad.taxCollected')}
            value={money(c.tax_collected)}
            delta={delta(c.tax_collected, p.tax_collected)}
            sub={t(india ? 'financial.pl.onInvoices' : 'financial.pl.onPaidSales')}
          />
        )}
        <Kpi label={t('financial.kpi.orders')} value={count(c.order_count)} delta={delta(c.order_count, p.order_count)} />
      </WidgetArea>

      <WidgetArea area="financial.pl.charts" period={d.range} kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.section.revenueCogsProfit')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series ?? []}
            keys={['revenue', 'cogs', 'gross_profit']}
            labels={metricLabels(t)}
            granularity={d.bucket}
          />
        }
        narrow={
          <MixDonutCard
            title={t('financial.section.revenueBySource')}
            segments={sources.map(s => ({
              label: s.label,
              value: s.revenue,
              color: SOURCE_COLOR[s.key] ?? SOURCE_FALLBACK,
            }))}
            total={money(c.revenue)}
            totalLabel={t('financial.kpi.revenue')}
          />
        }
      />
      </WidgetArea>

      <WidgetArea area="financial.pl.monthly" period={d.range} kind="blocks" cols={1}>
      <Section title={t('financial.section.monthlyPl')}>
        <Table
          rows={monthly}
          cols={cols}
          rowKey={m => m.month}
          empty={t('financial.pl.noPaidOrders')}
        />
      </Section>
      </WidgetArea>
    </div>
  )
}

function MonthDetail({ d, month }: { d: PL; month: string }) {
  const t = useTranslations('admin.commerce')
  const { money, count } = useStoreKpiFormats()
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const monthShort = (v: string) => f.date(monthStart(v), { month: 'short', year: 'numeric' })
  const monthLong = (v: string) => f.date(monthStart(v), { month: 'long', year: 'numeric' })
  const monthly = d.by_dim ?? []
  const m = monthly.find(r => r.month === month)
  const backHref = ap(`/admin/financial?tab=pl&from=${d.range.from}&to=${d.range.to}`)
  const { from: mFrom, to: mTo } = monthRange(month)
  // The month's figures count only its days inside the period.
  const monthPeriod = { from: mFrom > d.range.from ? mFrom : d.range.from, to: mTo < d.range.to ? mTo : d.range.to }

  if (!m) {
    return (
      <Section
        title={t('financial.pl.notInRange', { month: monthLong(month) })}
        action={
          <Link href={backHref} className="text-xs text-accent-500 hover:underline normal-case">
            {t('financial.pl.backToPl')}
          </Link>
        }
      >
        <p className="text-sm text-foreground-muted">
          {t('financial.pl.changePeriod')}
        </p>
      </Section>
    )
  }

  const sources: SourceRow[] = [
    { key: 'online', label: t('financial.method.website'), revenue: m.revenue_online },
    { key: 'business', label: 'B2B', revenue: m.revenue_business },
    { key: 'cash_sale', label: t('financial.txn.cashSale'), revenue: m.revenue_cash_sale },
    { key: 'marketplace', label: t('financial.tabs.marketplaces'), revenue: m.revenue_marketplace },
    { key: 'offline', label: t('financial.pl.offlineStore'), revenue: m.revenue_offline },
  ].filter(s => s.revenue > 0)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground uppercase tracking-wide">
          {t('financial.pl.monthTitle', { month: monthLong(month) })}
        </h2>
        <Link href={backHref} className="relative hit-44 text-xs text-accent-500 hover:underline">
          {t('financial.pl.backToPl')}
        </Link>
      </div>
      <WidgetArea area="financial.pl.kpis_2" period={monthPeriod}>
        <Kpi label={t('financial.kpi.revenue')} value={money(m.revenue)} sub={t('financial.counts.orders', { count: count(m.order_count) })} highlight />
        <Kpi label={t('financial.col.refunds')} value={money(m.refunds)} />
        <Kpi label={t('financial.kpi.netRevenue')} value={money(m.net_revenue)} />
        <Kpi label={t('financial.kpi.cogs')} value={money(m.cogs)} />
        <Kpi label={t('financial.kpi.grossProfit')} value={money(m.gross_profit)} sub={t('financial.pl.marginSub', { margin: m.gross_margin_pct })} />
        <Kpi label={t('financial.kpi.opExpenses')} value={money(m.operating_expenses)} />
        <Kpi label={t('financial.kpi.opProfit')} value={money(m.operating_profit)} />
        {(india || m.tax_collected > 0) && <Kpi label={india ? t('financial.kpi.gstCollected') : t('invoices.abroad.taxCollected')} value={money(m.tax_collected)} />}
      </WidgetArea>
      {sources.length > 0 && (
        <WidgetArea area="financial.pl.charts_2" period={monthPeriod} kind="blocks" cols={1}>
        <MixDonutCard
          title={t('financial.section.revenueBySource')}
          segments={sources.map(s => ({
            label: s.label,
            value: s.revenue,
            color: SOURCE_COLOR[s.key] ?? SOURCE_FALLBACK,
          }))}
          total={money(m.revenue)}
          totalLabel={t('financial.kpi.revenue')}
        />
        </WidgetArea>
      )}
      <Section
        title={t('financial.pl.drill')}
        action={
          <Link
            href={ap(`/admin/orders?from=${mFrom}&to=${mTo}`)}
            className="text-xs text-accent-500 hover:underline normal-case"
          >
            {t('financial.pl.ordersIn', { month: monthShort(month) })}
          </Link>
        }
      >
        <ul className="space-y-2 text-sm">
          <li>
            <Link
              href={ap(`/admin/orders?from=${mFrom}&to=${mTo}`)}
              className="text-accent-500 hover:underline"
            >
              {t('financial.pl.ordersInvoiced')}
            </Link>
          </li>
          <li>
            <Link
              href={ap(`/admin/financial?tab=payables&from=${mFrom}&to=${mTo}`)}
              className="text-accent-500 hover:underline"
            >
              {t('financial.pl.billsAndPayments')}
            </Link>
          </li>
          <li>
            <Link
              href={ap(`/admin/financial?tab=transactions&from=${mFrom}&to=${mTo}`)}
              className="text-accent-500 hover:underline"
            >
              {t('financial.pl.allTransactions')}
            </Link>
          </li>
        </ul>
      </Section>
    </div>
  )
}
