'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, ConfirmDialog, Dialog, FormButton, FormField, MoneyInput, TextInput, useActionToast } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import type { SupportedBank } from '@/lib/finance/bank-statements/types'
import type { BankAccountRow } from '@/lib/finance/bank-reconciliation/types'
import { errorKey } from './bank-ui'

const OTHER = '__other'

/** Add or edit a bank account. Only the last four digits of the number are asked for. */
export function AccountDialog({ account, banks, onClose, onSaved }: { account: BankAccountRow | null; banks: SupportedBank[]; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const known = account && banks.some(b => b.code === account.bankCode)
  const [bank, setBank] = useState(account ? (known ? account.bankCode : OTHER) : banks[0]?.code ?? OTHER)
  const [bankName, setBankName] = useState(account && !known ? account.bankName : '')
  const [last4, setLast4] = useState(account?.last4 ?? '')
  const [ifsc, setIfsc] = useState(account?.ifsc ?? '')
  const [nickname, setNickname] = useState(account?.nickname ?? '')
  const [holder, setHolder] = useState(account?.holder ?? '')
  const [opening, setOpening] = useState(account ? String(account.openingBalancePaise / 100) : '')
  const [openingDate, setOpeningDate] = useState(account?.openingBalanceDate ?? '')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    const picked = banks.find(b => b.code === bank)
    const name = picked ? picked.name : bankName.trim()
    if (!name) return setError(t('errors.bank_required'))
    setPending(true)
    setError(null)
    const json = { bankCode: picked ? picked.code : name, bankName: name, last4, ifsc, nickname, holder, currency: account?.currency ?? 'INR', openingBalance: opening || null, openingBalanceDate: openingDate || null }
    const r = account
      ? await api(`/api/admin/financial/bank/accounts/${account.id}`, { method: 'PATCH', json })
      : await api(`/api/admin/financial/bank/accounts`, { method: 'POST', json })
    setPending(false)
    if (!r.ok) return setError(t(errorKey(r.data.error)))
    toast.success(t('accounts.saved'))
    onSaved()
    onClose()
  }

  async function archive(archived: boolean) {
    if (!account) return
    setPending(true)
    const r = await api(`/api/admin/financial/bank/accounts/${account.id}`, { method: 'PATCH', json: { archived } })
    setPending(false)
    if (!r.ok) return setError(t(errorKey(r.data.error)))
    toast.success(archived ? t('accounts.archivedDone') : t('accounts.restored'))
    onSaved()
    onClose()
  }

  async function remove() {
    if (!account) return
    setPending(true)
    const r = await api<{ result: 'deleted' | 'archived' }>(`/api/admin/financial/bank/accounts/${account.id}`, { method: 'DELETE' })
    setPending(false)
    if (!r.ok) return setError(t(errorKey(r.data.error)))
    toast.success(r.data.result === 'deleted' ? t('accounts.removed') : t('accounts.archivedDone'))
    onSaved()
    onClose()
  }

  if (!canWrite) return null
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={account ? t('accounts.edit') : t('accounts.add')}
        headerActions={
          account ? (
            <>
              <button type="button" disabled={pending} onClick={() => archive(!account.archived)} aria-label={account.archived ? t('accounts.unarchive') : t('accounts.archive')} title={account.archived ? t('accounts.unarchive') : t('accounts.archive')} className="inline-flex h-control w-control items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary disabled:opacity-50">
                {account.archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
              </button>
              <button type="button" disabled={pending} onClick={() => setConfirm(true)} aria-label={t('accounts.remove')} title={t('accounts.remove')} className="inline-flex h-control w-control items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary disabled:opacity-50">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          ) : undefined
        }
        footer={
          <>
            <FormButton type="button" variant="secondary" onClick={onClose} disabled={pending}>
              {t('accounts.cancel')}
            </FormButton>
            <FormButton type="submit" form="bank-account-form" pending={pending}>
              {t('accounts.save')}
            </FormButton>
          </>
        }
      >
        <form id="bank-account-form" onSubmit={save} className="grid gap-4 md:grid-cols-2">
          <FormField label={t('accounts.fields.bank')} span={bank === OTHER ? 1 : 2}>
            <AdminSelect md value={bank} onChange={setBank} options={[...banks.map(b => ({ value: b.code, label: b.name })), { value: OTHER, label: t('accounts.fields.otherBank') }]} />
          </FormField>
          {bank === OTHER && (
            <FormField label={t('accounts.fields.bankName')} required>
              <TextInput value={bankName} onChange={e => setBankName(e.target.value)} maxLength={120} />
            </FormField>
          )}
          <FormField label={t('accounts.fields.last4')} hint={t('accounts.last4Hint')}>
            <TextInput value={last4} onChange={e => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" maxLength={4} />
          </FormField>
          <FormField label={t('accounts.fields.ifsc')}>
            <TextInput value={ifsc} onChange={e => setIfsc(e.target.value.toUpperCase())} maxLength={11} />
          </FormField>
          <FormField label={t('accounts.fields.nickname')}>
            <TextInput value={nickname} onChange={e => setNickname(e.target.value)} maxLength={60} />
          </FormField>
          <FormField label={t('accounts.fields.holder')}>
            <TextInput value={holder} onChange={e => setHolder(e.target.value)} maxLength={120} />
          </FormField>
          <FormField label={t('accounts.fields.openingBalance')}>
            <MoneyInput value={opening} onChange={e => setOpening(e.target.value)} />
          </FormField>
          <FormField label={t('accounts.fields.openingBalanceDate')}>
            <DatePicker value={openingDate} onChange={setOpeningDate} clearable aria-label={t('accounts.fields.openingBalanceDate')} />
          </FormField>
          {error && <p className="text-xs text-red-600 dark:text-red-400 md:col-span-2">{error}</p>}
        </form>
      </Dialog>
      <ConfirmDialog
        open={confirm}
        title={t('accounts.remove')}
        message={t('accounts.removeConfirm')}
        confirmLabel={t('accounts.remove')}
        variant="danger"
        onClose={ok => {
          setConfirm(false)
          if (ok) remove()
        }}
      />
    </>
  )
}
