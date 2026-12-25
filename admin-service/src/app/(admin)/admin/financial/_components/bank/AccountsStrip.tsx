'use client'

import { useTranslations } from 'next-intl'
import { Pencil, Plus } from 'lucide-react'
import type { BankAccountRow } from '@/lib/finance/bank-reconciliation/types'
import { accountName, rupees, useDay } from './bank-ui'

const card = 'min-w-[13rem] max-w-[16rem] shrink-0 rounded-xl border p-3 text-start transition-colors'

/** The store's accounts as cards: pick one to filter by it. */
export function AccountsStrip({
  accounts,
  selected,
  onSelect,
  onAdd,
  onEdit,
  showArchived,
  onShowArchived,
}: {
  accounts: BankAccountRow[]
  selected: string | null
  onSelect: (id: string | null) => void
  onAdd?: () => void
  onEdit?: (a: BankAccountRow) => void
  showArchived: boolean
  onShowArchived: (v: boolean) => void
}) {
  const t = useTranslations('admin.commerce.financial.bank')
  const day = useDay()
  const on = (id: string | null) => (selected === id ? 'border-accent-500 bg-surface-elevated' : 'border-border-default bg-surface-elevated hover:border-accent-400')
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('accounts.title')}</h2>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => onShowArchived(!showArchived)} className="text-xs text-foreground-muted hover:text-foreground">
            {showArchived ? t('accounts.hideArchived') : t('accounts.showArchived')}
          </button>
          {onAdd && (
            <button type="button" onClick={onAdd} className="inline-flex items-center gap-1 text-xs font-medium text-accent-600 hover:underline">
              <Plus className="h-3.5 w-3.5" />
              {t('accounts.add')}
            </button>
          )}
        </div>
      </div>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
        {accounts.length > 1 && (
          <button type="button" onClick={() => onSelect(null)} className={`${card} ${on(null)}`} aria-pressed={selected === null}>
            <p className="text-sm font-medium text-foreground">{t('accounts.all')}</p>
            <p className="mt-1 text-xs text-foreground-muted">{t('accounts.count', { count: accounts.length })}</p>
          </button>
        )}
        {accounts.map(a => (
          <div key={a.id} className={`${card} relative ${on(a.id)} ${a.archived ? 'opacity-60' : ''}`}>
            <button type="button" onClick={() => onSelect(selected === a.id ? null : a.id)} aria-pressed={selected === a.id} className="block w-full pe-6 max-md:pe-10 text-start">
              <p className="truncate text-sm font-medium text-foreground" title={accountName(a)}>
                {accountName(a)}
              </p>
              <p className="truncate text-xs text-foreground-muted">{a.nickname ? a.bankName : a.holder || '\u00a0'}</p>
              <p className="mt-2 text-base font-semibold tabular-nums text-foreground">{a.balancePaise != null ? rupees(a.balancePaise) : '-'}</p>
              <p className="text-xs text-foreground-muted">
                {a.archived ? t('accounts.archived') : a.lastStatementDate ? t('accounts.lastOn', { date: day(a.lastStatementDate) }) : t('accounts.noStatement')}
              </p>
              {a.open > 0 && <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">{t('accounts.open', { count: a.open })}</p>}
            </button>
            {onEdit && (
              <button type="button" onClick={() => onEdit(a)} aria-label={t('accounts.edit')} title={t('accounts.edit')} className="absolute end-2 top-2 inline-flex h-7 max-md:h-control w-7 max-md:w-control items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary">
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
