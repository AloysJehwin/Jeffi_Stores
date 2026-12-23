'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, FormButton, FormField, MoneyInput, TextArea, TextInput, useActionToast } from '@/components/admin/kit'
import type { BankTxnDetail } from '@/lib/finance/bank-reconciliation/types'
import { errorKey, rupees } from './bank-ui'

/** Records an unmatched payment as a paid expense and links it to the line. */
export function ExpenseForm({ line, open, onDone, onCancel }: { line: BankTxnDetail; open: number; onDone: (next: BankTxnDetail | null) => void; onCancel: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [supplier, setSupplier] = useState(line.counterparty ?? '')
  const [description, setDescription] = useState(line.description.slice(0, 200))
  const [gstin, setGstin] = useState('')
  const [tax, setTax] = useState('')
  const [notes, setNotes] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supplier.trim()) return setError(t('errors.supplier_required'))
    setPending(true)
    setError(null)
    const r = await api<{ expenseNumber: string; line: BankTxnDetail }>(`/api/admin/financial/bank/transactions/${line.id}/expense`, {
      method: 'POST',
      json: { supplierName: supplier.trim(), description: description.trim() || null, gstin: gstin.trim() || null, tax: tax || null, notes: notes.trim() || null },
    })
    setPending(false)
    if (!r.ok) return setError(t(errorKey(r.data.error)))
    toast.success(t('expense.created', { number: r.data.expenseNumber }))
    onDone(r.data.line)
  }

  if (!canWrite) return null
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-border-default p-3">
      <div>
        <p className="text-sm font-semibold text-foreground">{t('expense.title')}</p>
        <p className="text-xs text-foreground-muted">{t('expense.hint', { amount: rupees(open) })}</p>
      </div>
      <FormField label={t('expense.supplier')} required>
        <TextInput value={supplier} onChange={e => setSupplier(e.target.value)} maxLength={255} autoFocus />
      </FormField>
      <FormField label={t('expense.description')}>
        <TextInput value={description} onChange={e => setDescription(e.target.value)} maxLength={1000} />
      </FormField>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('expense.gstin')}>
          <TextInput value={gstin} onChange={e => setGstin(e.target.value.toUpperCase())} maxLength={15} />
        </FormField>
        <FormField label={t('expense.tax')} hint={t('expense.taxHint')}>
          <MoneyInput value={tax} onChange={e => setTax(e.target.value)} min={0} />
        </FormField>
      </div>
      <FormField label={t('expense.notes')}>
        <TextArea value={notes} onChange={e => setNotes(e.target.value)} rows={2} maxLength={1000} />
      </FormField>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <FormButton type="button" variant="secondary" onClick={onCancel}>
          {t('expense.cancel')}
        </FormButton>
        <FormButton pending={pending} pendingLabel={t('expense.creating')}>
          {t('expense.create')}
        </FormButton>
      </div>
    </form>
  )
}
