'use client'

import { Dispatch, SetStateAction } from 'react'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Dialog, FormField, TextInput, NumberInput } from '@/components/admin/kit'
import { paymentMethodOptions, btnPrimary, btnSecondary, useWholeMoney } from './shared'
import Ltr from '@/components/ui/Ltr'

type PayForm = { amount: string; payment_date: string; payment_method: string; reference: string }

export function PayablesPayModal({
  payModal,
  payForm,
  setPayForm,
  paying,
  submitPayment,
  closePayModal,
}: {
  payModal: any
  payForm: PayForm
  setPayForm: Dispatch<SetStateAction<PayForm>>
  paying: boolean
  submitPayment: () => void
  closePayModal: () => void
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const money = useWholeMoney()
  const india = useStoreIsIndia()
  // Abroad the code is a BIC, which an IBAN can do without.
  const hasBank = !!(payModal.supplier_account_number && (payModal.supplier_ifsc || !india))
  const hasUpi = !!payModal.supplier_upi_id
  return (
    <Dialog
      open
      onClose={closePayModal}
      title={payModal.supplier_name}
      description={t('financial.payModal.remaining', { amount: money(parseFloat(payModal.total_amount) - parseFloat(payModal.paid_amount)) })}
      footer={
        <>
          <button type="button" className={btnSecondary} onClick={closePayModal}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={btnPrimary} onClick={submitPayment} disabled={paying}>
            {paying ? tc('status.saving') : t('financial.payModal.recordPayment')}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {(hasBank || hasUpi) && (
          <div className="rounded-lg bg-surface-secondary px-3 py-2 text-xs space-y-0.5 break-words">
            {payModal.supplier_bank_name && (
              <p className="text-foreground-secondary">
                {t('financial.payModal.bank')} <span className="text-foreground">{payModal.supplier_bank_name}</span>
              </p>
            )}
            {hasBank && (
              <p className="text-foreground-secondary">
                {t('financial.payModal.account')} <span className="text-foreground font-mono"><Ltr>{payModal.supplier_account_number}</Ltr></span>
                {payModal.supplier_ifsc && (
                  <>
                    {' '}· {india ? 'IFSC' : t('suppliers.form.bic')}:{' '}
                    <span className="text-foreground font-mono"><Ltr>{payModal.supplier_ifsc}</Ltr></span>
                  </>
                )}
              </p>
            )}
            {hasUpi && (
              <p className="text-foreground-secondary">
                UPI: <span className="text-foreground font-mono"><Ltr>{payModal.supplier_upi_id}</Ltr></span>
              </p>
            )}
          </div>
        )}

        <div className="space-y-3">
          <FormField label={t('financial.col.amount')} required>
            <NumberInput step="0.01" value={payForm.amount} onChange={e => setPayForm(f => ({ ...f, amount: e.target.value }))} />
          </FormField>
          <FormField label={t('financial.payModal.paymentDate')} required>
            <DatePicker className="w-full" value={payForm.payment_date} onChange={v => setPayForm(f => ({ ...f, payment_date: v }))} />
          </FormField>
          <AdminSelect
            label={t('financial.col.method')}
            value={payForm.payment_method}
            onChange={v => setPayForm(f => ({ ...f, payment_method: v }))}
            options={paymentMethodOptions(t, india)}
          />
          <FormField label={t('financial.payModal.referenceUtr')}>
            <TextInput value={payForm.reference} onChange={e => setPayForm(f => ({ ...f, reference: e.target.value }))} />
          </FormField>
        </div>
      </div>
    </Dialog>
  )
}
