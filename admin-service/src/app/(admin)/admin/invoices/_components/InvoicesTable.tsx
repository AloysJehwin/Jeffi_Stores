'use client'

import { Check, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { isRegistered } from '@jeffi/gst/src/e-invoice'
import { PAYMENT_STATUS, StatusBadge, badgeCls, type InfiniteList } from '@/components/admin/kit'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import type { RowAction } from '@/components/admin/RowActions'
import HoverCard from '@/components/ui/HoverCard'
import Ltr from '@/components/ui/Ltr'
import { ap } from '@/lib/shared/admin-path'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { SOURCE_STATUS, type Invoice } from '../InvoicesClient'
import InvoicesMobileList from './InvoicesMobileList'

// The Invoices tab's list: orders' invoices and cash sales in one, ordered by the API (?sort&dir). Its own columns are
// only shown, hidden and moved: the rows come from several tables, so the list offers no extra ones.

interface Props {
  list: InfiniteList<Invoice>
  canWrite: boolean
  /** Money, a date and a source as the page writes them. */
  cur: (v: string) => string
  date: (s: string) => string
  sourceText: (source: string) => string
  sendingEmailId: string | null
  cancellingId: string | null
  onOpen: (inv: Invoice) => void
  onSendEmail: (inv: Invoice) => void
  onCancel: (inv: Invoice) => void
  onEdit: (id: string) => void
}

export default function InvoicesTable({ list, canWrite, cur, date, sourceText, sendingEmailId, cancellingId, onOpen, onSendEmail, onCancel, onEdit }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const phone = (inv: Invoice) => (india ? '+91 ' : '') + inv.customer_phone
  const viewHref = (inv: Invoice) => ap(inv.source === 'cash_sale' ? `/admin/cash-sale/${inv.id}/view` : `/admin/invoices/${inv.id}/view`)

  const cols: DataCol<Invoice>[] = [
    {
      key: 'invoice_number',
      label: t('invoices.cols.invoiceNo'),
      sortParam: 'invoice_number',
      ownClick: true,
      render: inv => (
        <>
          <HoverCard
            trigger={
              <a href={viewHref(inv)} className="font-mono text-sm font-semibold text-accent-500 hover:text-accent-600 hover:underline">
                {inv.invoice_number}
              </a>
            }
            align="left"
            side="bottom"
            width="260px"
          >
            <div className="space-y-2 p-3">
              <p className="font-mono text-sm font-semibold text-foreground"><Ltr>{inv.invoice_number}</Ltr></p>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                <span className="text-foreground-muted">{t('invoices.cols.customer')}</span>
                <span className="truncate font-medium text-foreground" title={inv.customer_name || undefined}>{inv.customer_name || '—'}</span>
                {inv.customer_phone && (
                  <>
                    <span className="text-foreground-muted">{t('invoices.cols.phone')}</span>
                    <span className="text-foreground">{phone(inv)}</span>
                  </>
                )}
                <span className="text-foreground-muted">{t('invoices.cols.date')}</span>
                <span className="text-foreground">{date(inv.invoice_date)}</span>
                <span className="text-foreground-muted">{t('invoices.list.total')}</span>
                <span className="font-semibold text-foreground">{cur(inv.total_amount)}</span>
                <span className="text-foreground-muted">{t('invoices.cols.payment')}</span>
                <span>
                  <StatusBadge status={inv.payment_status} map={PAYMENT_STATUS} />
                </span>
                <span className="text-foreground-muted">{t('invoices.cols.source')}</span>
                <span className="text-foreground">{sourceText(inv.source)}</span>
              </div>
            </div>
          </HoverCard>
          {inv.order_number && <div className="mt-0.5 font-mono text-xs text-foreground-muted"><Ltr>{inv.order_number}</Ltr></div>}
          {inv.ajio_invoice && <div className="mt-0.5 text-xs text-foreground-muted">{t('invoices.badges.ajioInvoice')}</div>}
        </>
      ),
    },
    {
      key: 'customer_name',
      label: t('invoices.cols.customer'),
      sortParam: 'customer_name',
      exportKey: 'customer',
      wrap: true,
      render: inv => (
        <>
          <div className="font-medium text-foreground">{inv.customer_name}</div>
          {inv.customer_phone && <div className="mt-0.5 text-xs text-foreground-muted">{phone(inv)}</div>}
          {inv.buyer_gstin && <div className="mt-0.5 font-mono text-xs text-foreground-muted"><Ltr>{inv.buyer_gstin}</Ltr></div>}
        </>
      ),
    },
    { key: 'invoice_date', label: t('invoices.cols.date'), sortParam: 'invoice_date', sortType: 'date', render: inv => <span className="text-foreground-secondary">{date(inv.invoice_date)}</span> },
    {
      key: 'total_amount',
      label: t('invoices.cols.amount'),
      sortParam: 'total_amount',
      exportKey: 'total',
      num: true,
      render: inv => (
        <>
          <div className="font-semibold text-foreground">{cur(inv.total_amount)}</div>
          {india && parseFloat(inv.taxable_amount) > 0 && <div className="mt-0.5 text-xs text-foreground-muted">{t('invoices.list.taxableAmount', { amount: cur(inv.taxable_amount) })}</div>}
        </>
      ),
    },
    { key: 'payment_status', label: t('invoices.cols.payment'), sortParam: 'payment_status', render: inv => <StatusBadge status={inv.payment_status} map={PAYMENT_STATUS} /> },
    {
      key: 'source',
      label: t('invoices.cols.source'),
      sortParam: 'source',
      render: inv => (
        <div className="flex flex-wrap items-center gap-1">
          <StatusBadge status={inv.source} map={SOURCE_STATUS} label={sourceText(inv.source)} />
          {inv.status === 'cancelled' && <span className={badgeCls('red')}>{tc('status.cancelled')}</span>}
        </div>
      ),
    },
    ...(india
      ? [
          {
            key: 'irn_status',
            label: t('invoices.cols.irn'),
            sortParam: 'irn_status',
            render: (inv: Invoice) =>
              inv.irn ? (
                <span className={`${badgeCls(inv.irn_status === 'generated' ? 'green' : 'amber')} inline-flex items-center gap-1`}>
                  {inv.irn_status === 'generated' ? (
                    <>
                      {/* i18n-ignore */}
                      <Check className="h-3 w-3" /> IRN
                    </>
                  ) : (
                    t('invoices.badges.stub')
                  )}
                </span>
              ) : (
                <span className="text-xs text-foreground-muted">—</span>
              ),
          },
        ]
      : []),
  ]

  const actions = (inv: Invoice): RowAction[] =>
    inv.source === 'cash_sale'
      ? [
          { key: 'download-receipt', kind: 'download', label: t('invoices.list.downloadReceiptPdf'), href: `/api/admin/cash-sale/${inv.id}/receipt`, target: '_blank' },
          { key: 'view-sale', kind: 'open', label: t('invoices.list.viewSale'), href: ap(`/admin/cash-sale/${inv.id}/view`) },
        ]
      : [
          { key: 'download-invoice', kind: 'download', label: t('invoices.list.downloadInvoicePdf'), href: `/api/orders/${inv.id}/invoice`, target: '_blank', hidden: !!inv.ajio_invoice },
          { key: 'view-invoice', kind: 'open', label: t('invoices.list.viewInvoice'), href: ap(`/admin/invoices/${inv.id}/view`) },
          { key: 'send-email', kind: 'email', label: t('invoices.list.sendEmailTo', { email: inv.customer_email }), hidden: !inv.customer_email, busy: sendingEmailId === inv.id, onSelect: () => onSendEmail(inv) },
          {
            key: 'edit',
            kind: 'edit',
            label: t('invoices.list.editInvoice'),
            scope: 'invoices:write',
            hidden: inv.source !== 'offline' || inv.status === 'cancelled' || isRegistered(inv),
            onSelect: () => onEdit(inv.id),
          },
          {
            key: 'cancel',
            label: t('invoices.cancelConfirm.title'),
            icon: X,
            variant: 'danger',
            scope: 'invoices:write',
            hidden: inv.source !== 'offline' || inv.status === 'cancelled',
            busy: cancellingId === inv.id,
            onSelect: () => onCancel(inv),
            confirm: {
              title: t('invoices.cancelConfirm.title'),
              message: t('invoices.cancelConfirm.message', { number: inv.invoice_number }),
              confirmLabel: t('invoices.cancelConfirm.title'),
              cancelLabel: t('invoices.discard.keep'),
              variant: 'danger',
            },
          },
        ]

  return (
    <DataTable
      rows={list.rows}
      cols={cols}
      rowKey={inv => inv.id}
      infinite={list}
      onRowClick={onOpen}
      rowActions={actions}
      mobile={rows => <InvoicesMobileList invoices={rows} canWrite={canWrite} sendingEmailId={sendingEmailId} cancellingId={cancellingId} onSendEmail={onSendEmail} onCancel={onCancel} />}
      ownColumns={{ list: 'invoices' }}
      cardHead={{ title: 'invoice_number', status: 'payment_status', amount: 'total_amount' }}
      tour="invoices.table"
      loadingHeads
      empty={{ title: t('invoices.list.emptyTitle'), body: t('invoices.list.emptyBody') }}
      noun={t('invoices.nounLower')}
    />
  )
}
