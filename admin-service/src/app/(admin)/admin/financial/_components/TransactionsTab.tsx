'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Banner, Kpi, Section, type Col } from '@/components/admin/channels/ui'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { TransactionsTabSkeleton } from './FinanceSkeletons'
import { KeyedTrendCard, MixDonutCard, type TrendPoint } from '@/components/admin/kit/charts'
import { delta } from '@/lib/overview/period'
import { ap } from '@/lib/shared/admin-path'
import {
  FinancePeriodBar,
  useFinancePeriod,
  type FinanceBucket,
  type FinanceOverviewContract,
} from './finance'
import { SplitRow } from '@/components/admin/kit'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

type Totals = { inflow: number; outflow: number; net: number; count: number }
type MethodRow = { method: string; inflow: number; outflow: number; count: number }
type PartyRow = {
  party: string
  party_type: 'customer' | 'supplier' | 'cash' | 'order'
  user_id: string | null
  supplier_id: string | null
  expense_id: string | null
  inflow: number
  outflow: number
  count: number
}
type TxnOverview = FinanceOverviewContract<Totals> & {
  series: TrendPoint[]
  bucket: FinanceBucket
  by_method: MethodRow[]
  by_party: PartyRow[]
}

const methodLabels = (t: T): Record<string, string> => ({
  bank_transfer: t('financial.txnMethod.bankTransfer'),
  manual_method: t('manualPay.txnMethod'),
  upi: 'UPI',
  cash: t('financial.payMethod.cash'),
  cheque: t('financial.payMethod.cheque'),
  card: t('financial.method.card'),
  online: t('financial.txnMethod.online'),
  cod: t('financial.method.cod'),
  wallet: t('financial.txnMethod.wallet'),
  unknown: t('financial.txnMethod.unknown'),
})
const METHOD_COLOR: Record<string, string> = {
  bank_transfer: 'rgb(59 130 246)',
  upi: 'rgb(16 185 129)',
  cash: 'rgb(234 179 8)',
  cheque: 'rgb(168 85 247)',
  card: 'rgb(236 72 153)',
  online: 'rgb(14 165 233)',
  cod: 'rgb(249 115 22)',
}
const FALLBACK = 'rgb(148 163 184)'
const SERIES_KEYS = ['inflow', 'outflow'] as const
const kindLabels = (t: T): Record<PartyRow['party_type'], string> => ({
  customer: t('financial.col.customer'),
  supplier: t('financial.col.supplier'),
  cash: t('financial.txn.cashSale'),
  order: t('financial.txn.guestOrder'),
})

const labelOf = (t: T, m: string) =>
  methodLabels(t)[m] ?? m.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

function partyHref(r: PartyRow): string | null {
  if (r.party_type === 'customer' && r.user_id) return `/admin/customers/${r.user_id}/view`
  if (r.party_type === 'supplier' && r.supplier_id) return `/admin/suppliers/${r.supplier_id}/view`
  if (r.party_type === 'supplier' && r.expense_id) return `/admin/financial/payables/${r.expense_id}/view`
  return null
}

export function TransactionsTab() {
  const { range } = useFinancePeriod()
  const { data, error, loading, reload } = useOverviewData<TxnOverview>(
    `/api/admin/financial/transactions?from=${range.from}&to=${range.to}`
  )
  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<ExportButton exportKey="financial.transactions" range={range} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <TransactionsTabSkeleton /> : data && <Body d={data} />}
    </div>
  )
}

function Body({ d }: { d: TxnOverview }) {
  const t = useTranslations('admin.commerce')
  const { money, count } = useStoreKpiFormats()
  const seriesLabels = { inflow: t('financial.kpi.inflow'), outflow: t('financial.kpi.outflow') }
  const kindLabel = kindLabels(t)
  const c = d.current
  const p = d.previous
  const methodSegments = d.by_method
    .map(r => ({
      label: labelOf(t, r.method),
      value: r.inflow + r.outflow,
      color: METHOD_COLOR[r.method] ?? FALLBACK,
    }))
    .filter(s => s.value > 0)

  const methodCols: Col<MethodRow>[] = [
    { key: 'method', label: t('financial.col.method'), render: r => labelOf(t, r.method), sort: r => r.method },
    { key: 'inflow', label: t('financial.col.inflow'), num: true, render: r => money(r.inflow), sort: r => r.inflow },
    { key: 'outflow', label: t('financial.col.outflow'), num: true, render: r => money(r.outflow), sort: r => r.outflow },
    {
      key: 'net',
      label: t('financial.col.net'),
      num: true,
      render: r => money(r.inflow - r.outflow),
      sort: r => r.inflow - r.outflow,
    },
    { key: 'count', label: t('financial.col.txns'), num: true, render: r => count(r.count), sort: r => r.count },
  ]
  const partyCols: Col<PartyRow>[] = [
    {
      key: 'party',
      wrap: true,
      label: t('financial.col.counterparty'),
      sort: r => r.party,
      render: r => {
        const href = partyHref(r)
        return href ? (
          <Link href={ap(href)} className="hover:text-accent-500 hover:underline">
            {r.party}
          </Link>
        ) : (
          <span>{r.party}</span>
        )
      },
    },
    { key: 'kind', label: t('financial.col.kind'), render: r => kindLabel[r.party_type] ?? r.party_type },
    { key: 'inflow', label: t('financial.col.inflow'), num: true, render: r => money(r.inflow), sort: r => r.inflow },
    { key: 'outflow', label: t('financial.col.outflow'), num: true, render: r => money(r.outflow), sort: r => r.outflow },
    { key: 'count', label: t('financial.col.txns'), num: true, render: r => count(r.count), sort: r => r.count },
  ]

  const partyKey = (r: PartyRow) =>
    `${r.party_type}:${r.user_id ?? r.supplier_id ?? r.expense_id ?? r.party}`

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.transactions.kpis">
        <Kpi
          label={t('financial.kpi.inflow')}
          value={money(c.inflow)}
          delta={delta(c.inflow, p.inflow)}
          sub={t('financial.txn.paymentsReceived')}
          highlight
        />
        <Kpi
          label={t('financial.kpi.outflow')}
          value={money(c.outflow)}
          delta={delta(c.outflow, p.outflow)}
          invert
          sub={t('financial.txn.paymentsMade')}
        />
        <Kpi
          label={t('financial.kpi.net')}
          value={money(c.net)}
          delta={delta(c.net, p.net)}
          sub={c.net >= 0 ? t('financial.txn.surplus') : t('financial.txn.deficit')}
        />
        <Kpi label={t('financial.tabs.transactions')} value={count(c.count)} delta={delta(c.count, p.count)} />
      </WidgetArea>

      <WidgetArea area="financial.transactions.charts" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.section.inflowVsOutflow')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series}
            keys={[...SERIES_KEYS]}
            labels={seriesLabels}
            granularity={d.bucket}
          />
        }
        narrow={
          <MixDonutCard
            title={t('financial.section.byMethod')}
            segments={methodSegments}
            total={money(c.inflow + c.outflow)}
            totalLabel={t('financial.txn.totalMovement')}
          />
        }
      />
      </WidgetArea>

      <Section title={t('financial.section.byMethod')}>
        <Table
          rows={d.by_method}
          cols={methodCols}
          rowKey={r => r.method}
          empty={t('financial.txn.noTransactions')}
        />
      </Section>

      <Section title={t('financial.section.topCounterparties')}>
        <Table
          rows={d.by_party}
          cols={partyCols}
          rowKey={partyKey}
          empty={t('financial.txn.noTransactions')}
        />
      </Section>
    </div>
  )
}
