'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Dialog, FormField, useActionToast } from '@/components/admin/kit'
import { useStoreDay } from '@/components/admin/kit/period'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { btnPrimary, btnSecondary, payWay, paymentMethodOptions } from './shared'

export type UnpaidInvoice = { order_id: string; order_number: string; invoice_number: string | null; customer_name: string; total_amount: number }

/** What the routes read as lib/finance/paid-by-hand does. */
export type Paid = { payment_mode: string; paid_on: string }

// An order's terms that are its way of paying too: the courier's cash, one of the store's own methods.
const OWN_WAYS = ['cod', 'manual_method']

/** Asks how and on which day money came in, wherever staff set an order, or several, to paid. */
export function PaidDialog({ about, terms, action, saving, onClose, onSave }: {
  about: string
  /** The orders' payment_mode. */
  terms?: string | null
  /** Title and button, "Mark paid" without one. */
  action?: string
  saving?: boolean
  onClose: () => void
  onSave: (paid: Paid) => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const { today } = useStoreDay()
  const own = terms && OWN_WAYS.includes(terms) ? terms : null
  const [way, setWay] = useState(own ?? 'bank_transfer')
  const [day, setDay] = useState(today)
  const label = action ?? t('financial.receivables.markPaid')

  return (
    <Dialog
      open
      onClose={onClose}
      title={label}
      description={about}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} onClick={() => onSave({ payment_mode: way, paid_on: day })} disabled={saving || !day}>
            {saving ? tc('status.saving') : label}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label={t('financial.payModal.paymentDate')} required>
          <DatePicker className="w-full" value={day} max={today} onChange={setDay} />
        </FormField>
        <AdminSelect
          label={t('financial.col.method')}
          value={way}
          onChange={setWay}
          options={[...(own ? [{ value: own, label: payWay(t, own).label }] : []), ...paymentMethodOptions(t, india), { value: 'card', label: t('financial.method.card') }]}
        />
      </div>
    </Dialog>
  )
}

/** Marks an invoice paid by the way and on the day its money came in, which is where Finance counts it. */
export function MarkPaidDialog({ invoice, onClose, onPaid }: { invoice: UnpaidInvoice; onClose: () => void; onPaid: () => void }) {
  const t = useTranslations('admin.commerce')
  const { money } = useStoreKpiFormats()
  const toast = useActionToast()
  const [saving, setSaving] = useState(false)

  const save = async (paid: Paid) => {
    setSaving(true)
    const ok = await fetch(`/api/admin/orders/${invoice.order_id}/payment-status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_status: 'paid', ...paid }),
    }).then(r => r.ok, () => false)
    toast.result({ ok }, { success: t('financial.receivables.markedPaid'), error: t('financial.receivables.markPaidFailed') })
    setSaving(false)
    if (ok) onPaid()
  }

  return (
    <PaidDialog
      about={`${invoice.invoice_number || invoice.order_number} · ${invoice.customer_name} · ${money(invoice.total_amount, 2)}`}
      saving={saving}
      onClose={onClose}
      onSave={save}
    />
  )
}
