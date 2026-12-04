'use client'

import { useState } from 'react'
import { Check, Download, Eye, Mail, X } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useConfirm } from '@/contexts/ConfirmContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { type Invoice, PAYMENT_COLORS, SOURCE_COLORS } from '../InvoicesClient'
import { badgeCls } from '@/components/admin/kit/tones'
import { PAYMENT_STATUS } from '@/components/admin/kit/status'

interface Props {
  invoices: Invoice[]
  canWrite: boolean
  sendingEmailId: string | null
  cancellingId: string | null
  onSendEmail: (inv: Invoice) => void
  onCancel: (inv: Invoice) => void
}

function fmt(n: number) {
  return n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtDate(s: string) {
  if (!s) return ''
  return new Date(s).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function sourceLabel(source: string) {
  return source === 'online' ? 'Online' : source === 'business' ? 'Business' : 'Offline'
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-foreground-muted">{label}</p>
      <p className="text-sm text-foreground font-medium break-words">{value}</p>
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
  const [selected, setSelected] = useState<Invoice | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const confirm = useConfirm()

  async function cancelInvoice(inv: Invoice) {
    if (!(await confirm({ title: 'Cancel Invoice', message: `Cancel invoice ${inv.invoice_number}? This action cannot be undone.`, confirmLabel: 'Cancel Invoice', cancelLabel: 'Keep', variant: 'danger' }))) return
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
        label: inv.source === 'cash_sale' ? 'View sale' : 'View invoice',
        icon: <Eye className="w-4 h-4" />,
        onSelect: () => window.open(viewHref(inv), '_self'),
      },
    ]
    if (!inv.ajio_invoice) {
      actions.push({
        key: 'pdf',
        label: inv.source === 'cash_sale' ? 'Download receipt PDF' : 'Download invoice PDF',
        icon: <Download className="w-4 h-4" />,
        onSelect: () => window.open(pdfHref(inv), '_blank', 'noopener,noreferrer'),
      })
    }
    if (inv.source !== 'cash_sale') {
      if (inv.customer_email) {
        actions.push({
          key: 'email',
          label: 'Send email',
          icon: <Mail className="w-4 h-4" />,
          disabled: sendingEmailId === inv.id,
          onSelect: () => onSendEmail(inv),
        })
      }
      if (inv.source === 'offline' && inv.status !== 'cancelled' && canWrite) {
        actions.push({
          key: 'cancel',
          label: 'Cancel invoice',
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
    <div className="md:hidden divide-y divide-border-default">
      {invoices.map(inv => (
        <div key={inv.id} className="py-3 first:pt-0 last:pb-0">
          <MobileListCard ariaLabel={`Open invoice ${inv.invoice_number}`} onTap={() => setSelected(inv)}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono font-semibold text-sm text-foreground truncate">{inv.invoice_number}</div>
                {inv.order_number && (
                  <div className="text-xs text-foreground-muted mt-0.5 font-mono truncate">{inv.order_number}</div>
                )}
                {inv.ajio_invoice && <div className="text-xs text-foreground-muted mt-0.5">AJIO invoice</div>}
              </div>
              <span className="font-semibold text-foreground text-sm shrink-0 tabular-nums">
                ₹{fmt(parseFloat(inv.total_amount))}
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
                  Cancelled
                </span>
              )}
              {inv.irn && (
                <span className={`${badgeCls(inv.irn_status === 'generated' ? 'green' : 'amber')} inline-flex items-center gap-1`}>
                  {inv.irn_status === 'generated' ? (
                    <>
                      <Check className="w-3 h-3" /> IRN
                    </>
                  ) : (
                    'IRN Stub'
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
            onClick={() => setActionsOpen(true)}
            className="w-full bg-accent-500 hover:bg-accent-600 text-white text-sm font-semibold py-3 rounded-lg transition-colors"
          >
            Actions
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
                  Cancelled
                </span>
              )}
            </div>
            <div>
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">Total</p>
              <p className="text-xl font-bold text-primary-500">₹{fmt(parseFloat(selected.total_amount))}</p>
              {parseFloat(selected.taxable_amount) > 0 && (
                <p className="text-xs text-foreground-muted mt-0.5">
                  Taxable ₹{fmt(parseFloat(selected.taxable_amount))}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border-default pt-4">
              <Field label="Customer" value={selected.customer_name || '—'} />
              <Field label="Phone" value={selected.customer_phone ? `+91 ${selected.customer_phone}` : '—'} />
              <Field label="Order" value={selected.order_number || '—'} />
              <Field label="GSTIN" value={selected.buyer_gstin || '—'} />
              {selected.ajio_invoice && <Field label="AJIO invoice" value={selected.invoice_number} />}
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!selected}
        onClose={() => setActionsOpen(false)}
        title={selected?.invoice_number}
        actions={selected ? buildActions(selected) : []}
      />
    </div>
  )
}
