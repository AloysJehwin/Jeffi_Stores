'use client'

import ShareMenu from '@/components/admin/share/ShareMenu'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

import { ap } from '@/lib/shared/admin-path'
import { Card, DataTable, DetailHeader, EmptyState, EntityPage, Field, Fields, Kpi, PageBody, StatusBadge, useStoreDay, type DataCol } from '@/components/admin/kit'
import { istToday } from '@/lib/overview/period'
import { paymentMethodOptions, payoutBadge, settlementStatus, useWholeMoney, type T } from '../../_components/shared'
import { ChangeLog } from '@/components/admin/change-log'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import PayableDetailLoading from './view/loading'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

function useDay() {
  const f = useStoreFormatters()
  return (s: string) => (s ? f.date(s, { day: '2-digit', month: 'short', year: 'numeric' }) || '—' : '—')
}

const methodLabels = (t: T): Record<string, string> => Object.fromEntries(paymentMethodOptions(t).map(o => [o.value, o.label]))

const paymentCols = (t: T, formatDate: (s: string) => string, money: (n: number) => string): DataCol<any>[] => {
  const methods = methodLabels(t)
  return [
    { key: 'date', label: t('financial.col.date'), sortType: 'date', sort: p => p.payment_date, render: p => <span className="whitespace-nowrap text-foreground-secondary">{formatDate(p.payment_date)}</span> },
    { key: 'method', label: t('financial.col.method'), sort: p => methods[p.payment_method] || p.payment_method, render: p => <span className="text-foreground-secondary">{methods[p.payment_method] || p.payment_method}</span> },
    { key: 'amount', label: t('financial.col.amount'), num: true, sort: p => parseFloat(p.amount), render: p => <span className="font-semibold text-foreground">{money(parseFloat(p.amount))}</span> },
    { key: 'ref', label: t('financial.payModal.referenceUtr'), sort: p => p.reference || '', render: p => <span className="font-mono text-xs text-foreground-secondary">{p.reference || '-'}</span> },
    { key: 'payout', label: t('financial.detail.payoutId'), sort: p => p.payout_id || '', render: p => <span className="font-mono text-xs text-foreground-secondary">{p.payout_id || '-'}</span> },
    { key: 'status', label: t('financial.col.status'), sort: p => p.payout_status ?? '', render: p => payoutBadge(t, p.payout_status) },
  ]
}

function PaymentCard({ p }: { p: any }) {
  const t = useTranslations('admin.commerce')
  const formatDate = useDay()
  const money = useWholeMoney()
  return (
    <div data-list-card="" className="rounded-xl border border-border-default bg-surface-elevated p-4 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-foreground-muted">{formatDate(p.payment_date)}</span>
        <span className="font-semibold text-foreground text-sm tabular-nums">{money(parseFloat(p.amount))}</span>
      </div>
      <div className="text-xs text-foreground-secondary">{methodLabels(t)[p.payment_method] || p.payment_method}</div>
      {(p.reference || p.payout_id) && <div className="text-xs text-foreground-secondary font-mono break-words">{p.payout_id || p.reference}</div>}
      {p.payout_status && payoutBadge(t, p.payout_status)}
    </div>
  )
}

export default function PayableDetailClient({ id }: { id: string }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const formatDate = useDay()
  const money = useWholeMoney()
  const { today, timeZone } = useStoreDay()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`/api/admin/financial/payables/${id}`)
      .then(r => r.json())
      .then(j => {
        setData(j)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [id])
  useLiveRefresh(() => {
    fetch(`/api/admin/financial/payables/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => j?.expense && setData(j))
      .catch(() => {})
  })

  if (!loading && !data?.expense) {
    return (
      <PageBody>
        <EmptyState title={t('financial.detail.notFound')} action={{ label: t('financial.detail.backToPayables'), href: ap('/admin/financial?tab=payables') }} />
      </PageBody>
    )
  }

  if (loading || !data?.expense) {
    return <PayableDetailLoading />
  }

  const e = data.expense
  const payments: any[] = data.payments || []
  const totalPaid = payments.reduce((s: number, p: any) => s + parseFloat(p.amount), 0)
  const remaining = parseFloat(e.total_amount) - totalPaid
  // Late from the day after the due date on the store's calendar, not from midnight UTC of the due date.
  const overdue = e.due_date && e.status !== 'paid' && istToday(new Date(e.due_date), timeZone) < today

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap('/admin/financial'), label: t('financial.title') }}
          title={<span className="font-mono"><Ltr>{e.expense_number}</Ltr></span>}
          status={<StatusBadge status={e.status} map={settlementStatus(t)} />}
          subtitle={e.supplier_name}
          actions={<ShareMenu title={e.expense_number} task />}
        />
      }
      kpis={
        <WidgetArea area="financial.payables.detail.kpis">
          <Kpi label={t('financial.detail.total')} value={money(parseFloat(e.total_amount))} highlight />
          <Kpi label={t('financial.col.paid')} value={money(totalPaid)} />
          <Kpi label={t('financial.detail.remaining')} value={remaining > 0 ? money(remaining) : money(0)} />
        </WidgetArea>
      }
      main={
        <>
        <Card title={t('financial.detail.history')} flush>
          {payments.length === 0 ? (
            <EmptyState bare title={t('financial.detail.noPayments')} />
          ) : (
            <DataTable<any> bare paged rows={payments} cols={paymentCols(t, formatDate, money)} rowKey={p => p.id} mobileCard={p => <PaymentCard p={p} />} />
          )}
        </Card>
        <ChangeLog kind="payable" id={id} version={`${e.updated_at}|${payments.length}`} />
        </>
      }
      aside={
        <>
          <Card title={t('financial.detail.billDetails')}>
            <Fields cols={1}>
              <Field label={t('financial.col.supplier')} value={e.supplier_name} />
              {e.supplier_gstin && <Field label={india ? 'GSTIN' : t('financial.abroad.taxId')} value={e.supplier_gstin} mono copy={e.supplier_gstin} />}
              {e.description && <Field label={t('financial.payables.description')} value={e.description} />}
              <Field label={t('financial.detail.billDate')} value={formatDate(e.expense_date)} />
              {e.due_date && (
                <Field label={t('financial.detail.dueDate')} value={<span className={overdue ? 'font-medium text-red-600 dark:text-red-400' : ''}>{formatDate(e.due_date)}</span>} />
              )}
              {e.notes && <Field label={t('financial.payables.notes')} value={e.notes} />}
            </Fields>
          </Card>

          <Card title={t('financial.detail.amounts')}>
            <Fields cols={1}>
              <Field label={t('financial.detail.baseAmount')} value={money(parseFloat(e.amount))} />
              {parseFloat(e.tax_amount) > 0 && <Field label={t('financial.detail.tax')} value={money(parseFloat(e.tax_amount))} />}
              <Field label={t('financial.detail.total')} value={<span className="font-bold">{money(parseFloat(e.total_amount))}</span>} />
              <Field label={t('financial.col.paid')} value={<span className="font-medium text-green-600 dark:text-green-400">{money(totalPaid)}</span>} />
              {remaining > 0 && <Field label={t('financial.detail.remaining')} value={<span className="font-semibold text-red-600 dark:text-red-400">{money(remaining)}</span>} />}
            </Fields>
          </Card>

          {e.po_number && (
            <Card
              title={t('financial.detail.linkedPo')}
              action={
                <Link href={ap(`/admin/purchase-orders?tab=orders&po=${e.po_number}`)} className="relative hit-44 text-xs text-accent-500 hover:underline">
                  {t('financial.detail.viewInInventory')}
                </Link>
              }
            >
              <Fields cols={1}>
                <Field label={t('financial.detail.poNumber')} value={e.po_number} mono />
                {e.po_status && <Field label={t('financial.detail.poStatus')} value={<span className="capitalize">{e.po_status}</span>} />}
                {e.po_order_date && <Field label={t('financial.detail.orderDate')} value={formatDate(e.po_order_date)} />}
                {e.po_expected_date && <Field label={t('financial.detail.expected')} value={formatDate(e.po_expected_date)} />}
              </Fields>
            </Card>
          )}
        </>
      }
    />
  )
}
