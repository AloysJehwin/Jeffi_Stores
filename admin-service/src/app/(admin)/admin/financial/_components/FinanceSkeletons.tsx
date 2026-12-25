'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import { SplitRow } from '@/components/admin/kit'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

// Each finance tab's body while its data loads: real KPI labels, chart and section titles.

function ChartRow({ chart, donut }: { chart: string; donut: string }) {
  return (
    <SplitRow
      at="xl"
      wide={
        <LoadingChart title={chart} />
      }
      narrow={
        <LoadingSection title={donut} lines={4} />
      }
    />
  )
}

function TableSection({ title, columns, rows = 5, numeric }: { title: string; columns: string[]; rows?: number; numeric?: string[] }) {
  return (
    <LoadingSection title={title}>
      <LoadingTable bare rows={rows} columns={columns} numeric={numeric} />
    </LoadingSection>
  )
}

function useLabels() {
  const t = useTranslations('admin.commerce')
  // i18n-keys: admin.commerce.financial.col.*
  const cols = (...keys: string[]) => keys.map(k => t(`financial.col.${k}`))
  return { t, cols }
}

function Body({ children }: { children: ReactNode }) {
  return <div className="space-y-5 max-md:space-y-4">{children}</div>
}

export function OverviewTabSkeleton() {
  const { t } = useLabels()
  const india = useStoreIsIndia()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.netSales'), t('financial.kpi.grossMargin'), t('financial.kpi.inflow'), t('financial.kpi.outflow'), t('financial.kpi.netCash'), t('financial.kpi.refundsIssued'), t('financial.tabs.receivables'), t('financial.kpi.payablesDue7'), ...(india ? [t('financial.kpi.codAwaiting')] : [])]} />
      <LoadingSection title={t('financial.section.needsAttention')} lines={4} />
      <ChartRow chart={t('financial.section.cashFlow')} donut={t('financial.section.outflowComposition')} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('financial.section.receivablesAging')} lines={4} />
        <LoadingSection title={t('financial.section.payablesAging')} lines={4} />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <LoadingSection title={t('financial.section.salesByMethod')} lines={4} />
        <LoadingSection title={t('financial.section.salesByChannel')} lines={4} />
        <LoadingChart title={t('financial.section.revenueVsExpenses')} height="h-40" />
      </div>
    </Body>
  )
}

export function ReceivablesTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.outstanding'), t('financial.kpi.overdue60'), t('financial.kpi.avgDays'), t('financial.kpi.invoices')]} />
      <ChartRow chart={t('financial.section.outstandingByAging')} donut={t('financial.section.aging')} />
      <TableSection title={t('financial.section.topDebtors')} columns={cols('customer', 'invoices', 'oldest', 'outstanding')} numeric={cols('invoices', 'oldest', 'outstanding')} />
      <TableSection title={t('financial.section.overdueInvoices')} columns={cols('invoice', 'customer', 'date', 'days', 'amount')} numeric={cols('days', 'amount')} />
    </Body>
  )
}

export function PayablesTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.outstanding'), t('financial.kpi.overdue'), t('financial.kpi.dueThisWeek'), t('financial.kpi.paidInPeriod'), t('financial.kpi.openBills')]} />
      <ChartRow chart={t('financial.section.outflowByMethod')} donut={t('financial.section.aging')} />
      <TableSection title={t('financial.section.openBills')} columns={cols('bill', 'due', 'amount', 'paid', 'dueNow', 'status')} numeric={cols('amount', 'paid', 'dueNow')} />
      <TableSection title={t('financial.section.topSuppliers')} columns={cols('supplier', 'openBills', 'overdue', 'outstanding')} numeric={cols('openBills', 'overdue', 'outstanding')} />
    </Body>
  )
}

export function TransactionsTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.inflow'), t('financial.kpi.outflow'), t('financial.kpi.net'), t('financial.tabs.transactions')]} />
      <ChartRow chart={t('financial.section.inflowVsOutflow')} donut={t('financial.section.byMethod')} />
      <TableSection title={t('financial.section.byMethod')} columns={cols('method', 'inflow', 'outflow', 'net', 'txns')} numeric={cols('inflow', 'outflow', 'net', 'txns')} />
      <TableSection title={t('financial.section.topCounterparties')} columns={cols('counterparty', 'kind', 'inflow', 'outflow', 'txns')} numeric={cols('inflow', 'outflow', 'txns')} />
    </Body>
  )
}

export function PLTabSkeleton() {
  const { t, cols } = useLabels()
  const india = useStoreIsIndia()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.revenue'), t('financial.kpi.netRevenue'), t('financial.kpi.cogs'), t('financial.kpi.grossProfit'), t('financial.kpi.opExpenses'), t('financial.kpi.opProfit'), ...(india ? [t('financial.kpi.gstCollected')] : []), t('financial.kpi.orders')]} />
      <ChartRow chart={t('financial.section.revenueCogsProfit')} donut={t('financial.section.revenueBySource')} />
      <TableSection title={t('financial.section.monthlyPl')} columns={cols('month', 'revenue', 'refunds', 'netRev', 'cogs', 'grossProfit', 'margin', 'opExp', 'opProfit', 'orders')} numeric={cols('revenue', 'refunds', 'netRev', 'cogs', 'grossProfit', 'margin', 'opExp', 'opProfit', 'orders')} />
    </Body>
  )
}

export function CashflowTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.cashIn'), t('financial.kpi.cashOut'), t('financial.kpi.net'), t('financial.kpi.openingBalance'), t('financial.kpi.closingBalance')]} />
      <ChartRow chart={t('financial.section.cashFlow')} donut={t('financial.section.cashInBySource')} />
      <TableSection title={t('financial.section.monthlyCashflow')} columns={cols('month', 'cashIn', 'supplier', 'refunds', 'cashOut', 'net', 'balance')} numeric={cols('cashIn', 'supplier', 'refunds', 'cashOut', 'net', 'balance')} />
    </Body>
  )
}

export function CodRemittanceTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.collected'), t('financial.kpi.pending'), t('financial.kpi.remitted')]} />
      <ChartRow chart={t('financial.section.weeklyCollection')} donut={t('financial.section.byStatus')} />
      <TableSection title={t('financial.section.orders')} columns={cols('order', 'customer', 'amount', 'status', 'delivered', 'remitted')} numeric={cols('amount')} />
    </Body>
  )
}

export function MessagingTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.totalSpend'), 'SMS', 'WhatsApp', t('financial.kpi.email'), t('financial.kpi.sends'), t('financial.kpi.failed')]} />
      <ChartRow chart={t('financial.section.spendByChannel')} donut={t('financial.section.byChannel')} />
      <TableSection title={t('financial.section.byDirection')} rows={3} columns={cols('direction', 'sends', 'spent')} numeric={cols('sends', 'spent')} />
      <TableSection title={t('financial.section.byTemplate')} columns={cols('template', 'channel', 'sends', 'spent')} numeric={cols('sends', 'spent')} />
      <TableSection title={t('financial.section.byCampaign')} columns={cols('campaign', 'channel', 'sends', 'spent')} numeric={cols('sends', 'spent')} />
      <TableSection title={t('financial.section.topRecipients')} columns={cols('recipient', 'channel', 'sends', 'spent')} numeric={cols('sends', 'spent')} />
    </Body>
  )
}

export function AiCostsTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.chargedToWallet'), t('financial.kpi.calls'), t('financial.kpi.failed'), t('financial.kpi.unpaid')]} />
      <ChartRow chart={t('financial.section.chargedByProvider')} donut={t('financial.section.byCapability')} />
      <TableSection title={t('financial.section.byFeature')} columns={cols('feature', 'calls', 'chargedToWallet', 'failed')} numeric={cols('calls', 'chargedToWallet', 'failed')} />
      <TableSection title={t('financial.section.byProvider')} rows={3} columns={cols('provider', 'calls', 'chargedToWallet', 'failed')} numeric={cols('calls', 'chargedToWallet', 'failed')} />
    </Body>
  )
}

export function DisputesTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.open'), t('financial.kpi.dueIn3'), t('financial.kpi.lost'), t('financial.kpi.won')]} />
      <TableSection title={t('financial.section.chargebacks')} columns={cols('order', 'amount', 'reason', 'status', 'respondBy', 'opened')} numeric={cols('amount')} />
    </Body>
  )
}

export function RazorpaySettlementsTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.settledToBank'), t('financial.kpi.rzpFees'), t('financial.kpi.awaitingSettlement')]} />
      <TableSection title={t('financial.section.settlements')} columns={cols('settled', 'settlement', 'utr', 'toBank', 'feesGst', 'lines')} numeric={cols('toBank', 'feesGst', 'lines')} />
      <TableSection title={t('financial.section.awaitingSettlement')} columns={cols('order', 'payment', 'amount', 'paid', 'expectedBy')} numeric={cols('amount')} />
    </Body>
  )
}

export function RoutePayoutsTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.onlineSales'), t('financial.kpi.platformCommission'), t('financial.kpi.gatewayFees'), t('financial.kpi.yourShare'), t('financial.kpi.paidToBank'), t('financial.kpi.notPaidOut')]} />
      <TableSection title={t('financial.section.payoutsToBank')} columns={cols('paidOut', 'payout', 'utr', 'toBank', 'feesGst', 'payments')} numeric={cols('toBank', 'feesGst', 'payments')} />
      <TableSection title={t('financial.section.notPaidOut')} columns={cols('paid', 'order', 'payment', 'yourShare', 'status')} numeric={cols('payment', 'yourShare')} />
    </Body>
  )
}

export function MarketplaceSettlementsTabSkeleton() {
  const { t, cols } = useLabels()
  return (
    <Body>
      <LoadingKpis labels={[t('financial.kpi.settledToBank'), t('financial.kpi.commissionFees'), t('financial.kpi.receivable'), t('financial.kpi.overdue')]} />
      <TableSection title={t('financial.section.byMarketplace')} rows={3} columns={cols('marketplace', 'payouts', 'sales', 'commissionFees', 'tcsTds', 'refunds', 'settled', 'receivable', 'lastSettled')} numeric={cols('payouts', 'sales', 'commissionFees', 'tcsTds', 'refunds', 'settled', 'receivable')} />
      <TableSection title={t('financial.section.payouts')} columns={cols('settled', 'marketplace', 'reference', 'sales', 'charges')} numeric={cols('sales', 'charges')} />
    </Body>
  )
}

/** A settlement's lines while they load. */
export function SettlementLinesSkeleton() {
  const { cols } = useLabels()
  return (
    <div className="space-y-3">
      <LoadingLines lines={1} />
      <LoadingTable bare rows={3} columns={cols('type', 'razorpayId', 'amount', 'feeGst', 'net', 'paid')} numeric={cols('amount', 'feeGst', 'net')} />
    </div>
  )
}
