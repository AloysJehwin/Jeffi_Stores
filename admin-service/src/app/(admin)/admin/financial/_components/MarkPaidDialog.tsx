'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Dialog, FormField, useActionToast } from '@/components/admin/kit'
import { useStoreDay } from '@/components/admin/kit/period'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { btnPrimary, btnSecondary, paymentMethodOptions } from './shared'

export type UnpaidInvoice = { order_id: string; order_number: string; invoice_number: string | null; customer_name: string; total_amount: number }

/** Marks an invoice paid by the way and on the day its money came in, which is where Finance counts it. */
export function MarkPaidDialog({ invoice, onClose, onPaid }: { invoice: UnpaidInvoice; onClose: () => void; onPaid: () => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const { money } = useStoreKpiFormats()
  const india = useStoreIsIndia()
  const toast = useActionToast()
  const { today } = useStoreDay()
  const [way, setWay] = useState('bank_transfer')
  const [day, setDay] = useState(today)
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    const ok = await fetch(`/api/admin/orders/${invoice.order_id}/payment-status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_status: 'paid', payment_mode: way, paid_on: day }),
    }).then(r => r.ok, () => false)
    toast.result({ ok }, { success: t('financial.receivables.markedPaid'), error: t('financial.receivables.markPaidFailed') })
    setSaving(false)
    if (ok) onPaid()
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('financial.receivables.markPaid')}
      description={`${invoice.invoice_number || invoice.order_number} · ${invoice.customer_name} · ${money(invoice.total_amount, 2)}`}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} onClick={save} disabled={saving || !day}>
            {saving ? tc('status.saving') : t('financial.receivables.markPaid')}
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
          options={[...paymentMethodOptions(t, india), { value: 'card', label: t('financial.method.card') }]}
        />
      </div>
    </Dialog>
  )
}
