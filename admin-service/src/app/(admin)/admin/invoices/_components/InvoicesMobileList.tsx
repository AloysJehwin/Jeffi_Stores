'use client'

import { useState } from 'react'
import { Check, Download, Eye, Mail, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { moneyText } from '@/lib/orders/store-money'
import { useAp } from '@/contexts/AdminHostContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { type Invoice, PAYMENT_COLORS, SOURCE_COLORS } from '../InvoicesClient'
import { badgeCls } from '@/components/admin/kit/tones'
import { PAYMENT_STATUS } from '@/components/admin/kit/status'
import Ltr from '@/components/ui/Ltr'

interface Props {
  invoices: Invoice[]
  canWrite: boolean
  sendingEmailId: string | null
  cancellingId: string | null
  onSendEmail: (inv: Invoice) => void
  onCancel: (inv: Invoice) => void
}

function fmt(n: number) {
  return formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function sourceKey(source: string) {
  return source === 'online' ? 'online' : source === 'business' ? 'business' : 'offline'
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-foreground-muted">{label}</p>
      <p className="text-sm text-foreground font-medium [overflow-wrap:anywhere]">{value}</p>
    </div>
  )
}

export default function InvoicesMobileList({
  invoices,
  canWrite,
  sendingEmailId,
  cancellingId,
  onSendEmail,
  onCancel,
}: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  // Amounts in the store's currency; India keeps its rupee text.
  const currency = useStoreConfig().region?.currency
  const money = (v: string) => moneyText(parseFloat(v), currency, fmt(parseFloat(v)))
  const fmtDate = (s: string) => (s ? f.date(s) : '')
  // i18n-keys: admin.commerce.invoices.source.*
  const sourceLabel = (source: string) => t(`invoices.source.${sourceKey(source)}`)
  const [selected, setSelected] = useState<Invoice | null>(null)
  // The action sheet takes the details sheet's place: one sheet at a time.
  const [actionsFor, setActionsFor] = useState<Invoice | null>(null)
  const confirm = useConfirm()
  const india = useStoreIsIndia()

  async function cancelInvoice(inv: Invoice) {
    if (!(await confirm({ title: t('invoices.cancelConfirm.title'), message: t('invoices.cancelConfirm.message', { number: inv.invoice_number }), confirmLabel: t('invoices.cancelConfirm.title'), cancelLabel: t('invoices.discard.keep'), variant: 'danger' }))) return
    onCancel(inv)
  }

  function viewHref(inv: Invoice) {
    return ap(inv.source === 'cash_sale' ? `/admin/cash-sale/${inv.id}/view` : `/admin/invoices/${inv.id}/view`)
  }

  function pdfHref(inv: Invoice) {
    return inv.source === 'cash_sale' ? `/api/admin/cash-sale/${inv.id}/receipt` : `/api/orders/${inv.id}/invoice`
  }

  function buildActions(inv: Invoice): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: inv.source === 'cash_sale' ? t('invoices.mobile.viewSale') : t('invoices.mobile.viewInvoice'),
        icon: <Eye className="w-4 h-4" />,
        href: viewHref(inv),
      },
    ]
    if (!inv.ajio_invoice) {
      actions.push({
        key: 'pdf',
        label: inv.source === 'cash_sale' ? t('invoices.mobile.downloadReceiptPdf') : t('invoices.mobile.downloadInvoicePdf'),
        icon: <Download className="w-4 h-4" />,
        onSelect: () => window.open(pdfHref(inv), '_blank', 'noopener,noreferrer'),
      })
    }
    if (inv.source !== 'cash_sale') {
      if (inv.customer_email) {
        actions.push({
          key: 'email',
          label: t('invoices.mobile.sendEmail'),
          icon: <Mail className="w-4 h-4" />,
          disabled: sendingEmailId === inv.id,
          onSelect: () => onSendEmail(inv),
        })
      }
      if (inv.source === 'offline' && inv.status !== 'cancelled' && canWrite) {
        actions.push({
          key: 'cancel',
          label: t('invoices.mobile.cancelInvoice'),
          icon: <X className="w-4 h-4" />,
          danger: true,
          disabled: cancellingId === inv.id,
          onSelect: () => cancelInvoice(inv),
        })
      }
    }
    return actions
  }

  return (
    <div className="md:hidden space-y-3">
      {invoices.map(inv => (
        <div key={inv.id}>
          <MobileListCard ownId={inv.id} ariaLabel={t('invoices.mobile.open', { number: inv.invoice_number })} href={viewHref(inv)} name={inv.invoice_number} onTap={() => setSelected(inv)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono font-semibold text-sm text-foreground [overflow-wrap:anywhere]"><Ltr>{inv.invoice_number}</Ltr></div>
                {inv.order_number && (
                  <div className="text-xs text-foreground-muted mt-0.5 font-mono [overflow-wrap:anywhere]"><Ltr>{inv.order_number}</Ltr></div>
                )}
                {inv.ajio_invoice && <div className="text-xs text-foreground-muted mt-0.5">{t('invoices.badges.ajioInvoice')}</div>}
              </div>
              <span className="font-semibold text-foreground text-sm shrink-0 tabular-nums">
                {money(inv.total_amount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 mt-2">
              <span className="text-sm text-foreground font-medium truncate" title={inv.customer_name || undefined}>{inv.customer_name}</span>
              <span className="text-xs text-foreground-muted shrink-0">{fmtDate(inv.invoice_date)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span
                className={PAYMENT_COLORS[inv.payment_status] || badgeCls()}
              >
                {PAYMENT_STATUS[inv.payment_status]?.label ?? inv.payment_status}
              </span>
              <span className={SOURCE_COLORS[inv.source] || badgeCls()}>
                {sourceLabel(inv.source)}
              </span>
              {inv.status === 'cancelled' && (
                <span className={badgeCls('red')}>
                  {tc('status.cancelled')}
                </span>
              )}
              {inv.irn && (
                <span className={`${badgeCls(inv.irn_status === 'generated' ? 'green' : 'amber')} inline-flex items-center gap-1`}>
                  {inv.irn_status === 'generated' ? (
                    <>
                      {/* i18n-ignore */}
                      <Check className="w-3 h-3" /> IRN
                    </>
                  ) : (
                    t('invoices.badges.irnStub')
                  )}
                </span>
              )}
            </div>
          </MobileListCard>
        </div>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.invoice_number}
        subtitle={selected ? fmtDate(selected.invoice_date) : undefined}
        footer={
          <button
            type="button"
            onClick={() => {
              setActionsFor(selected)
              setSelected(null)
            }}
            className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
          >
            {t('invoices.cols.actions')}
          </button>
        }
      >
        {selected && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap gap-2">
              <span
                className={PAYMENT_COLORS[selected.payment_status] || badgeCls()}
              >
                {PAYMENT_STATUS[selected.payment_status]?.label ?? selected.payment_status}
              </span>
              <span
                className={SOURCE_COLORS[selected.source] || badgeCls()}
              >
                {sourceLabel(selected.source)}
              </span>
              {selected.status === 'cancelled' && (
                <span className={badgeCls('red')}>
                  {tc('status.cancelled')}
                </span>
              )}
            </div>
            <div>
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('invoices.list.total')}</p>
              <p className="text-xl font-bold text-primary-500">{money(selected.total_amount)}</p>
              {india && parseFloat(selected.taxable_amount) > 0 && (
                <p className="text-xs text-foreground-muted mt-0.5">
                  {t('invoices.list.taxableAmount', { amount: money(selected.taxable_amount) })}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
              <Field label={t('invoices.cols.customer')} value={selected.customer_name || '—'} />
              <Field label={t('invoices.cols.phone')} value={selected.customer_phone ? (india ? `+91 ${selected.customer_phone}` : selected.customer_phone) : '—'} />
              <Field label={t('invoices.modal.order')} value={selected.order_number || '—'} />
              <Field label={india ? 'GSTIN' : t('financial.abroad.taxId')} value={selected.buyer_gstin || '—'} />
              {selected.ajio_invoice && <Field label={t('invoices.badges.ajioInvoice')} value={selected.invoice_number} />}
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={!!actionsFor}
        onClose={() => setActionsFor(null)}
        title={actionsFor?.invoice_number}
        actions={actionsFor ? buildActions(actionsFor) : []}
      />
    </div>
  )
}
