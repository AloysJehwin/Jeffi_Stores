'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { FormButton, FormField, MoneyInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { EXTERNAL_REFUND_METHODS, RAZORPAY_ONLY_METHODS, WEBHOOK_ONLY_METHODS, type ExternalRefundMethod } from '@/lib/payments/external-refund'

interface ExternalRefundFormProps {
  endpoint: string
  amount: number
  /** The money came in through Razorpay, so a dispute or dashboard refund applies. */
  razorpayPaid: boolean
  amountEditable?: boolean
  /** Offer to email the customer (order refunds; change refunds send nothing). */
  notifyOption?: boolean
  submitLabel?: string
  onCancel: () => void
}

// The form's layout follows its card, not the window: beside the order it has about 200 px, where a button takes the
// whole width and may wrap.
const NARROW_BTN = '[@container_(max-width:16rem)]:h-auto [@container_(max-width:16rem)]:min-h-control [@container_(max-width:16rem)]:w-full [@container_(max-width:16rem)]:whitespace-normal [@container_(max-width:16rem)]:py-1.5'

/** Records a refund that reached the customer without the in-app Razorpay call. */
export default function ExternalRefundForm({ endpoint, amount, razorpayPaid, amountEditable, notifyOption, submitLabel, onCancel }: ExternalRefundFormProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const currency = useStoreConfig().region?.currency
  const india = useStoreIsIndia()
  const referenceHints: Partial<Record<ExternalRefundMethod, string>> = {
    razorpay_dispute: t('orders.externalRefund.hintDispute'),
    razorpay_dashboard: t('orders.externalRefund.hintDashboard'),
    bank_transfer: india ? t('orders.externalRefund.hintBank') : t('orders.externalRefund.abroad.hintBank'),
    upi: t('orders.externalRefund.hintUpi'),
    cheque: t('orders.externalRefund.hintCheque'),
  }
  const methods = (Object.keys(EXTERNAL_REFUND_METHODS) as ExternalRefundMethod[]).filter(m => ((india && razorpayPaid) || !RAZORPAY_ONLY_METHODS.includes(m)) && (india || m !== 'upi') && !WEBHOOK_ONLY_METHODS.includes(m))
  const [method, setMethod] = useState<ExternalRefundMethod>(methods[0])
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [value, setValue] = useState(amount.toFixed(2))
  const [notify, setNotify] = useState(method !== 'razorpay_dispute')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { showToast } = useToast()
  const router = useRouter()

  async function submit() {
    setError(null)
    if (method === 'other' && !note.trim()) return setError(t('orders.externalRefund.noteRequired'))
    const n = Number(value)
    if (amountEditable && !(n > 0)) return setError(t('orders.externalRefund.amountRequired'))
    setPending(true)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          external: { method, reference, note },
          ...(amountEditable ? { amount: n } : {}),
          ...(notifyOption ? { notify } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.code === 'refund_busy' ? t('orders.refund.busy') : data.error || t('orders.externalRefund.failed'))
      showToast(t('orders.externalRefund.recorded', { amount: moneyText(amountEditable ? n : amount, currency, {}) }), 'success')
      router.refresh()
      onCancel()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="[container-type:inline-size] space-y-3 rounded-lg border border-border-default p-3">
      <div className="grid grid-cols-1 gap-3 [@container_(min-width:22rem)]:grid-cols-2">
        <FormField label={t('orders.externalRefund.via')} required>
          <AdminSelect
            value={method}
            options={methods.map(m => ({ value: m, label: EXTERNAL_REFUND_METHODS[m] }))}
            onChange={v => {
              setMethod(v as ExternalRefundMethod)
              setNotify(v !== 'razorpay_dispute')
            }}
          />
        </FormField>
        {amountEditable ? (
          <FormField label={t('orders.externalRefund.amount')} required>
            <MoneyInput value={value} min={0} onChange={e => setValue(e.target.value)} />
          </FormField>
        ) : null}
        <div className={amountEditable ? 'min-w-0 [@container_(min-width:22rem)]:col-span-2' : 'min-w-0'}>
          <FormField label={t('orders.externalRefund.reference')}>
            <TextInput value={reference} maxLength={120} placeholder={referenceHints[method] ?? t('orders.externalRefund.optional')} onChange={e => setReference(e.target.value)} />
          </FormField>
        </div>
      </div>
      <FormField label={t('orders.externalRefund.note')} required={method === 'other'}>
        <TextArea rows={2} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder={t('orders.externalRefund.optional')} />
      </FormField>
      {notifyOption ? <Toggle size="sm" checked={notify} onChange={setNotify} label={t('orders.externalRefund.notify')} /> : null}
      {error ? <p className="[overflow-wrap:anywhere] text-xs text-red-600 dark:text-red-400">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <FormButton type="button" className={NARROW_BTN} onClick={submit} pending={pending} pendingLabel={tc('status.saving')}>
          {submitLabel ?? t('orders.externalRefund.submit')}
        </FormButton>
        <FormButton type="button" variant="secondary" className={NARROW_BTN} onClick={onCancel} disabled={pending}>
          {tc('actions.cancel')}
        </FormButton>
      </div>
    </div>
  )
}

/** Payment card link: a refund made outside the app on an order that isn't cancelled or returned (e.g. a lost dispute). */
export function RecordRefundLink({ orderId, amount, razorpayPaid }: { orderId: string; amount: number; razorpayPaid: boolean }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const [open, setOpen] = useState(false)
  return (
    <RequireWrite scope="orders:write">
      {open ? (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-foreground-muted">{india ? t('orders.externalRefund.linkNote') : t('orders.externalRefund.abroad.linkNote')}</p>
          <ExternalRefundForm endpoint={`/api/orders/${orderId}/refund`} amount={amount} razorpayPaid={razorpayPaid} amountEditable notifyOption onCancel={() => setOpen(false)} />
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="mt-3 text-xs font-medium text-accent-600 hover:underline dark:text-accent-400 max-md:relative max-md:hit-44">
          {t('orders.externalRefund.linkButton')}
        </button>
      )}
    </RequireWrite>
  )
}
