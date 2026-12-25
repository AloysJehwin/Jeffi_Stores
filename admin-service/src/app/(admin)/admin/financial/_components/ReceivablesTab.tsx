'use client'

import { ExportButton } from '@/components/admin/export/ExportButton'
import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast, SplitRow } from '@/components/admin/kit'
import {
  Banner,
  Kpi,
  Section,
  Table,
  btnGhost,
  type Col,
} from '@/components/admin/channels/ui'
import { CardTable } from '@/components/admin/kit/card-table'
import { useOverviewData } from '@/components/admin/overview/kit'
import { ReceivablesTabSkeleton } from './FinanceSkeletons'
import { KeyedTrendCard } from '@/components/admin/kit/charts'
import { delta } from '@/lib/overview/period'
import {
  AGING_COLORS,
  AgingDonutCard,
  FinancePeriodBar,
  useFinancePeriod,
  type FinanceOverviewContract,
} from './finance'
import type { T } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import Ltr from '@/components/ui/Ltr'

// Finance → Receivables, cloned from the AiCosts tab shape. Range comes from the shared ?from&to;
// each row deep-links into orders/customers and the mark-paid button hits the existing write route.

type Totals = { outstanding: number; invoice_count: number; overdue: number; avg_days: number }
type AgingKey = 'd0_30' | 'd31_60' | 'd60_plus'
type AgingRow = { key: AgingKey; amount: number; count: number }
type DebtorRow = {
  user_id: string | null
  order_id: string
  customer_name: string
  customer_phone: string | null
  outstanding: number
  invoice_count: number
  oldest_days: number
}
type OverdueRow = {
  order_id: string
  order_number: string
  invoice_number: string | null
  customer_name: string
  user_id: string | null
  total_amount: number
  invoice_date: string
  days_outstanding: number
  aging_bucket: AgingKey
  payment_status: string
}
type Receivables = FinanceOverviewContract<Totals> & {
  by_aging: AgingRow[]
  top_debtors: DebtorRow[]
  overdue: OverdueRow[]
}

const agingLabels = (t: T): Record<AgingKey, string> => ({
  d0_30: t('financial.aging.d0to30'),
  d31_60: t('financial.aging.d31to60'),
  d60_plus: t('financial.aging.d60plus'),
})
const AGING_COLOR: Record<AgingKey, string> = {
  d0_30: AGING_COLORS.current,
  d31_60: AGING_COLORS.d31_60,
  d60_plus: AGING_COLORS.d90_plus,
}
const AGING_SERIES_KEYS: AgingKey[] = ['d0_30', 'd31_60', 'd60_plus']

export function ReceivablesTab() {
  const { from, to } = useFinancePeriod('30d')
  const { data, error, loading, reload } = useOverviewData<Receivables>(
    `/api/admin/financial/receivables?from=${from}&to=${to}`
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <FinancePeriodBar onRefresh={reload} busy={loading} actions={<ExportButton exportKey="financial.receivables" range={{ from, to }} />} />
      {error && <Banner ok={false}>{error}</Banner>}
      {loading && !data ? <ReceivablesTabSkeleton /> : data && <Body d={data} onChanged={reload} />}
    </div>
  )
}

function Body({ d, onChanged }: { d: Receivables; onChanged: () => void }) {
  const t = useTranslations('admin.commerce')
  const { money, count } = useStoreKpiFormats()
  const india = useStoreIsIndia()
  const agingLabel = agingLabels(t)
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [paying, setPaying] = useState<string | null>(null)
  const c = d.current
  const p = d.previous
  const agingTotal = d.by_aging.reduce((s, r) => s + r.amount, 0)

  const markPaid = async (orderId: string) => {
    setPaying(orderId)
    try {
      const r = await fetch(`/api/admin/orders/${orderId}/payment-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payment_status: 'paid' }),
      })
      toast.result({ ok: r.ok }, { success: t('financial.receivables.markedPaid'), error: t('financial.receivables.markPaidFailed') })
      if (r.ok) onChanged()
    } finally {
      setPaying(null)
    }
  }

  const customerHref = (r: { user_id: string | null; order_id: string }) =>
    r.user_id ? ap(`/admin/customers/${r.user_id}/view`) : ap(`/admin/orders/${r.order_id}/view`)

  const debtorCols: Col<DebtorRow>[] = [
    {
      key: 'customer',
      wrap: true,
      label: t('financial.col.customer'),
      render: r => (
        <Link href={customerHref(r)} className="font-medium text-foreground hover:text-accent-500 hover:underline">
          {r.customer_name || t('financial.receivables.guest')}
          {r.customer_phone &&
            (india ? (
              <span className="ms-2 text-xs text-foreground-muted">+91 {r.customer_phone}</span>
            ) : (
              <span className="ms-2 text-xs text-foreground-muted"><Ltr>{r.customer_phone}</Ltr></span>
            ))}
        </Link>
      ),
    },
    { key: 'invoices', label: t('financial.col.invoices'), num: true, render: r => count(r.invoice_count) },
    { key: 'oldest', label: t('financial.col.oldest'), num: true, render: r => t('financial.receivables.daysShort', { days: r.oldest_days }) },
    { key: 'outstanding', label: t('financial.col.outstanding'), num: true, render: r => money(r.outstanding, 2) },
  ]

  const overdueCols: Col<OverdueRow>[] = [
    {
      key: 'invoice',
      label: t('financial.col.invoice'),
      render: r => (
        <Link href={ap(`/admin/orders/${r.order_id}/view`)} className="font-mono text-xs text-foreground hover:text-accent-500 hover:underline">
          {r.invoice_number || r.order_number}
        </Link>
      ),
    },
    {
      key: 'customer',
      wrap: true,
      label: t('financial.col.customer'),
      render: r =>
        r.user_id ? (
          <Link href={ap(`/admin/customers/${r.user_id}/view`)} className="text-foreground hover:text-accent-500 hover:underline">
            {r.customer_name}
          </Link>
        ) : (
          <span className="text-foreground">{r.customer_name}</span>
        ),
    },
    { key: 'date', label: t('financial.col.date'), render: r => r.invoice_date },
    { key: 'days', label: t('financial.col.days'), num: true, render: r => t('financial.receivables.daysShort', { days: r.days_outstanding }) },
    { key: 'amount', label: t('financial.col.amount'), num: true, render: r => money(r.total_amount, 2) },
    {
      key: 'action',
      label: '',
      render: r =>
        canWrite ? (
          <div className="text-end">
            <button
              type="button"
              className={btnGhost}
              disabled={paying === r.order_id}
              onClick={() => markPaid(r.order_id)}
            >
              {paying === r.order_id ? '…' : t('financial.receivables.markPaid')}
            </button>
          </div>
        ) : null,
    },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="financial.receivables.kpis">
        <Kpi
          label={t('financial.kpi.outstanding')}
          value={money(c.outstanding, 2)}
          delta={delta(c.outstanding, p.outstanding)}
          invert
          highlight
          sub={t('financial.overview.unpaidCount', { count: count(c.invoice_count) })}
        />
        <Kpi label={t('financial.kpi.overdue60')} value={money(c.overdue, 2)} delta={delta(c.overdue, p.overdue)} invert />
        <Kpi
          label={t('financial.kpi.avgDays')}
          value={t('financial.receivables.daysShort', { days: c.avg_days })}
          delta={delta(c.avg_days, p.avg_days)}
          invert
        />
        <Kpi
          label={t('financial.kpi.invoices')}
          value={count(c.invoice_count)}
          delta={delta(c.invoice_count, p.invoice_count)}
          invert
        />
      </WidgetArea>

      <WidgetArea area="financial.receivables.charts" kind="blocks" cols={1}>
      <SplitRow
        at="xl"
        wide={
          // i18n-keys: admin.commerce.financial.chart.granHint.*
          <KeyedTrendCard
            title={t('financial.section.outstandingByAging')}
            hint={t(`financial.chart.granHint.${d.bucket}`)}
            data={d.series ?? []}
            keys={AGING_SERIES_KEYS}
            labels={agingLabel}
            granularity={d.bucket}
          />
        }
        narrow={
          <AgingDonutCard
            rows={d.by_aging.map(a => ({ label: agingLabel[a.key], value: a.amount, color: AGING_COLOR[a.key] }))}
            total={money(agingTotal)}
            centerLabel={t('financial.kpi.outstanding')}
          />
        }
      />
      </WidgetArea>

      <Section title={t('financial.section.topDebtors')}>
        <Table
          rows={d.top_debtors}
          cols={debtorCols}
          rowKey={r => `${r.user_id ?? 'guest'}-${r.order_id}`}
          empty={t('financial.receivables.noUnpaidCustomers')}
        />
      </Section>

      <Section title={t('financial.section.overdueInvoices')}>
        <CardTable rows={d.overdue} cols={overdueCols} rowKey={r => r.order_id} empty={t('financial.receivables.nothingOverdue')} />
      </Section>
    </div>
  )
}
