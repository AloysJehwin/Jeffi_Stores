'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { Badge, Banner, Kpi, Section, count, money, type Col, type Tone } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { MarketplaceSettlementsTabSkeleton } from './FinanceSkeletons'
import { ap } from '@/lib/shared/admin-path'
import type { ChannelSummary, MarketplaceSettlementsOverview, RecentSettlement, SettlementChannel } from '@/lib/marketplace/settlements'
import { FinancePeriodBar, useFinancePeriod } from './finance'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const PATH: Record<SettlementChannel, string> = { myntra: '/admin/myntra?tab=settlements', ajio: '/admin/ajio?tab=settlements', flipkart: '/admin/flipkart?tab=settlements', amazon: '/admin/amazon' }
const TONE: Record<SettlementChannel, Tone> = { myntra: 'red', ajio: 'blue', flipkart: 'blue', amazon: 'amber' }
const LABEL: Record<SettlementChannel, string> = { myntra: 'Myntra', ajio: 'AJIO', flipkart: 'Flipkart', amazon: 'Amazon' }

type FmtDate = (v: string | null) => string

const channelCols = (t: T, fmtDate: FmtDate): Col<ChannelSummary>[] => [
  {
    key: 'channel',
    label: t('financial.col.marketplace'),
    render: r => (
      <Link href={ap(PATH[r.channel])} className="font-medium text-accent-600 hover:underline">
        {r.label}
      </Link>
    ),
  },
  { key: 'count', label: t('financial.col.payouts'), num: true, render: r => count(r.count), sort: r => r.count },
  { key: 'gross', label: t('financial.col.sales'), num: true, render: r => money(r.gross), sort: r => r.gross },
  { key: 'charges', label: t('financial.col.commissionFees'), num: true, render: r => money(r.charges), sort: r => r.charges },
  { key: 'tax', label: t('financial.col.tcsTds'), num: true, render: r => money(r.tax), sort: r => r.tax },
  { key: 'refunds', label: t('financial.col.refunds'), num: true, render: r => money(r.refunds), sort: r => r.refunds },
  { key: 'net', label: t('financial.col.settled'), num: true, render: r => <span className="font-medium">{money(r.net)}</span>, sort: r => r.net },
  {
    key: 'receivable',
    label: t('financial.col.receivable'),
    num: true,
    render: r =>
      r.receivable ? (
        <span title={t('financial.marketplace.nothingSettled', { count: count(r.receivable.unsettledOrders) })}>
          {money(r.receivable.unsettledValue)}
          {r.receivable.overdueOrders > 0 && (
            <span className="ml-1.5">
              <Badge tone="red">{t('financial.counts.overdue', { count: count(r.receivable.overdueOrders) })}</Badge>
            </span>
          )}
        </span>
      ) : (
        <span className="text-foreground-muted">-</span>
      ),
    sort: r => r.receivable?.unsettledValue ?? -1,
  },
  { key: 'last', label: t('financial.col.lastSettled'), render: r => fmtDate(r.lastSettledOn), sort: r => r.lastSettledOn ?? '' },
]

const recentCols = (t: T, fmtDate: FmtDate): Col<RecentSettlement>[] => [
  { key: 'date', label: t('financial.col.settled'), render: r => fmtDate(r.settled_on), sort: r => r.settled_on ?? '' },
  { key: 'channel', label: t('financial.col.marketplace'), render: r => <Badge tone={TONE[r.channel]}>{LABEL[r.channel]}</Badge> },
  { key: 'ref', label: t('financial.col.reference'), render: r => <span className="font-mono text-xs">{r.ref}</span> },
  { key: 'gross', label: t('financial.col.sales'), num: true, render: r => money(r.gross), sort: r => r.gross },
  { key: 'charges', label: t('financial.col.charges'), num: true, render: r => money(r.charges), sort: r => r.charges },
  { key: 'net', label: t('financial.col.settled'), num: true, render: r => money(r.net), sort: r => r.net },
]

/** Myntra and AJIO payouts with what is still receivable, and Amazon's settlements (read-only). */
export function MarketplaceSettlementsTab() {
  const t = useTranslations('admin.commerce')
  const f = createFormatters(useLocale())
  const fmtDate: FmtDate = v => (v ? f.date(`${v}T00:00:00+05:30`, { day: 'numeric', month: 'short', year: 'numeric' }) || '-' : '-')
  const { range } = useFinancePeriod()
  const { data: d, error, loading, reload } = useOverviewData<MarketplaceSettlementsOverview>(`/api/admin/financial/marketplace-settlements?from=${range.from}&to=${range.to}`)
  return (
    <div className="space-y-5">
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<ExportButton exportKey="financial.marketplace-settlements" range={range} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !d ? (
        <MarketplaceSettlementsTabSkeleton />
      ) : (
        d && (
          <>
            <WidgetArea area="financial.marketplace_settlements.kpis">
              <Kpi label={t('financial.kpi.settledToBank')} value={money(d.totals.net)} sub={t('financial.marketplace.periodSub')} highlight />
              <Kpi label={t('financial.kpi.commissionFees')} value={money(d.totals.charges)} />
              <Kpi label={t('financial.kpi.receivable')} value={money(d.totals.receivable)} sub={t('financial.marketplace.receivableSub')} />
              <Kpi label={t('financial.kpi.overdue')} value={count(d.totals.overdue)} sub={t('financial.marketplace.overdueSub')} />
            </WidgetArea>
            <Section title={t('financial.section.byMarketplace')}>
              <Table rows={d.channels} cols={channelCols(t, fmtDate)} rowKey={r => r.channel} />
              <p className="mt-3 text-xs text-foreground-muted">
                {t('financial.marketplace.note')}
              </p>
            </Section>
            <Section title={t('financial.section.payouts')}>
              <Table rows={d.recent} cols={recentCols(t, fmtDate)} rowKey={r => `${r.channel}:${r.ref}`} empty={t('financial.marketplace.noPayouts')} />
            </Section>
          </>
        )
      )}
    </div>
  )
}
