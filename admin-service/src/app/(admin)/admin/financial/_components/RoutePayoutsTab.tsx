'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useTranslations } from 'next-intl'
import { Banner, Kpi, Section, count, money, type Col } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { RoutePayoutsTabSkeleton } from './FinanceSkeletons'
import { badgeCls } from '@/components/admin/kit'
import type { RouteOverview, RoutePayoutRow, RoutePendingRow } from '@/lib/payments/rzp-route-report'
import RazorpayAccountCard from '@/components/admin/RazorpayAccountCard'
import { FinancePeriodBar, useFinancePeriod } from './finance'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

const stages = (t: T): Record<RoutePendingRow['stage'], { label: string; tone: 'amber' | 'blue' | 'red' }> => ({
  awaiting: { label: t('financial.route.stage.awaiting'), tone: 'amber' },
  on_hold: { label: t('financial.route.stage.onHold'), tone: 'blue' },
  failed: { label: t('financial.route.stage.failed'), tone: 'red' },
})

/** A store paid through the platform's Razorpay: its sales, its share, and payouts to its bank. */
export function RoutePayoutsTab({ ownPending = false }: { ownPending?: boolean }) {
  const t = useTranslations('admin.commerce')
  const { range } = useFinancePeriod()
  const { data, error, loading, reload } = useOverviewData<RouteOverview>(`/api/admin/financial/route-payouts?from=${range.from}&to=${range.to}`)
  return (
    <div className="space-y-5 max-md:space-y-4">
      <RazorpayAccountCard />
      {ownPending && (
        <Banner ok={false}>{t('financial.route.ownKeysPending')}</Banner>
      )}
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<ExportButton exportKey="financial.route-payouts" range={range} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <RoutePayoutsTabSkeleton /> : data && <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: RouteOverview }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const fmtDate = (v: string | null) => (v ? f.date(v, { day: 'numeric', month: 'short', year: 'numeric' }) || '-' : '-')
  const stage = stages(t)
  const totals = d.totals
  const payoutCols: Col<RoutePayoutRow>[] = [
    { key: 'at', label: t('financial.col.paidOut'), sort: r => r.settled_at ?? '', render: r => fmtDate(r.settled_at) },
    { key: 'id', label: t('financial.col.payout'), render: r => <span className="font-mono text-xs">{r.id}</span> },
    { key: 'utr', label: t('financial.col.utr'), render: r => <span className="font-mono text-xs">{r.utr || '-'}</span> },
    { key: 'amount', label: t('financial.col.toBank'), num: true, sort: r => r.amount, render: r => money(r.amount) },
    { key: 'fees', label: t('financial.col.feesGst'), num: true, render: r => money(r.fees) },
    { key: 'payments', label: t('financial.col.payments'), num: true, render: r => count(r.payments) },
  ]
  const pendingCols: Col<RoutePendingRow>[] = [
    { key: 'at', label: t('financial.col.paid'), sort: r => r.occurred_at, render: r => fmtDate(r.occurred_at) },
    { key: 'order', label: t('financial.col.order'), render: r => <span className="font-mono text-xs">{r.order_ref || '-'}</span> },
    { key: 'gross', label: t('financial.col.payment'), num: true, sort: r => r.gross, render: r => money(r.gross) },
    { key: 'share', label: t('financial.col.yourShare'), num: true, sort: r => r.share, render: r => money(r.share) },
    {
      key: 'stage',
      label: t('financial.col.status'),
      render: r => (
        <span className={badgeCls(stage[r.stage].tone)} title={r.failure_reason ?? undefined}>
          {stage[r.stage].label}
        </span>
      ),
    },
  ]
  const due = d.pending.awaitingTransfer + d.pending.onHold
  return (
    <div className="space-y-5 max-md:space-y-4">
      {!d.payoutTarget.linked && (
        <Banner ok={false}>{t('financial.route.noBank')}</Banner>
      )}
      <WidgetArea area="financial.route_payouts.kpis">
        <Kpi label={t('financial.kpi.onlineSales')} value={money(totals.gross)} sub={t('financial.counts.payments', { count: count(totals.payments) })} />
        <Kpi label={t('financial.kpi.platformCommission')} value={money(totals.commission)} />
        <Kpi label={t('financial.kpi.gatewayFees')} value={money(totals.fees)} sub={t('financial.route.razorpayInclGst')} />
        <Kpi label={t('financial.kpi.yourShare')} value={money(totals.share)} sub={totals.refunded ? t('financial.counts.refundedAmount', { amount: money(totals.refunded) }) : undefined} />
        <Kpi label={t('financial.kpi.paidToBank')} value={money(d.paidOut.amount)} sub={t('financial.counts.payouts', { count: count(d.paidOut.count) })} highlight />
        <Kpi
          label={t('financial.kpi.notPaidOut')}
          value={money(due)}
          sub={d.payoutTarget.dailyPayout ? t('financial.route.paidDaily') : t('financial.route.paidWeekly')}
        />
      </WidgetArea>

      <Section title={t('financial.section.payoutsToBank')}>
        <Table rows={d.payouts} cols={payoutCols} rowKey={r => r.id} empty={t('financial.route.noPayouts')} />
      </Section>

      <Section title={d.pending.failed ? t('financial.route.notPaidOutFailed', { count: count(d.pending.failed) }) : t('financial.section.notPaidOut')}>
        <Table rows={d.pendingRows} cols={pendingCols} rowKey={r => r.id} empty={t('financial.route.allPaid')} />
      </Section>
    </div>
  )
}
