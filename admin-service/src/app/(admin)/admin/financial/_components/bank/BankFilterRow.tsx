'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal, Wrench } from 'lucide-react'
import { Dialog, FormButton, FormField, SegmentedControl } from '@/components/admin/kit'
import { joinFilterValues, splitFilterValues } from '@jeffi/list-filters'
import AdminSelect from '@/components/admin/AdminSelect'
import AdminMultiSelect from '@/components/admin/AdminMultiSelect'
import { BANK_CHANNELS, MATCH_STATUSES, type BankAccountRow, type BankMatchStatus } from '@/lib/finance/bank-reconciliation/types'
import { accountName } from './bank-ui'
import { BankSearch } from './BankSearch'

export type StatusFilter = 'all' | 'open' | BankMatchStatus

export interface BankFilters {
  /** all, open, or one or more match states pipe-joined. */
  status: string
  q: string
  accountId: string | null
  direction: 'in' | 'out' | null
  /** One or more channels, pipe-joined. */
  channel: string | null
  from: string
  to: string
}

export const EMPTY_FILTERS: BankFilters = { status: 'all', q: '', accountId: null, direction: null, channel: null, from: '', to: '' }

export function filterQuery(f: BankFilters, page: number, pageSize: number): string {
  const q = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  if (f.status !== 'all') q.set('status', f.status)
  for (const k of ['q', 'accountId', 'direction', 'channel', 'from', 'to'] as const) if (f[k]) q.set(k, f[k] as string)
  return q.toString()
}

/** The cards and months follow the account and the period. */
export function summaryQuery(f: BankFilters): string {
  const q = new URLSearchParams()
  for (const k of ['accountId', 'from', 'to'] as const) if (f[k]) q.set(k, f[k] as string)
  const qs = q.toString()
  return qs ? `?${qs}` : ''
}

const QUICK: StatusFilter[] = ['all', 'open', 'suggested', 'matched', 'ignored']
const OPEN_STATES: BankMatchStatus[] = ['unmatched', 'suggested', 'partial']
const isQuick = (s: string): s is StatusFilter => (QUICK as string[]).includes(s)
/** The states a status filter stands for; ticking exactly the open ones reads as Open again. */
export const statesOf = (s: string) => (s === 'all' ? [] : s === 'open' ? OPEN_STATES : splitFilterValues(s, { commas: true }))
export const statusOf = (v: string[]) =>
  !v.length ? 'all' : v.length === OPEN_STATES.length && OPEN_STATES.every(s => v.includes(s)) ? 'open' : joinFilterValues(v)
const iconBtn = 'relative inline-flex h-control w-8 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary'

export function BankFilterRow({ value, onChange, accounts, onTools }: { value: BankFilters; onChange: (f: BankFilters) => void; accounts: BankAccountRow[]; onTools: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const [open, setOpen] = useState(false)
  // i18n-keys: admin.commerce.financial.bank.status.*
  const statusLabel = (s: StatusFilter) => (s === 'all' ? t('filters.all') : s === 'open' ? t('filters.open') : t(`status.${s}`))
  const extra = [value.accountId, value.direction, value.channel].filter(Boolean).length + (isQuick(value.status) ? 0 : 1)
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="max-w-full overflow-x-auto">
        <SegmentedControl
          ariaLabel={t('filters.status')}
          options={QUICK.map(s => ({ value: s, label: statusLabel(s) }))}
          value={isQuick(value.status) ? value.status : null}
          onChange={s => onChange({ ...value, status: s })}
        />
      </div>
      <BankSearch value={value.q} onChange={q => onChange({ ...value, q })} accountId={value.accountId} />
      <button type="button" onClick={() => setOpen(true)} aria-label={t('filters.title')} title={t('filters.title')} className={iconBtn}>
        <SlidersHorizontal className="h-4 w-4" />
        {extra > 0 && <span className="absolute -end-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-500 px-1 text-[10px] font-semibold text-white">{extra}</span>}
      </button>
      <button type="button" onClick={onTools} aria-label={t('tools.title')} title={t('tools.title')} className={iconBtn}>
        <Wrench className="h-4 w-4" />
      </button>
      {open && <FiltersDialog value={value} accounts={accounts} statusLabel={statusLabel} onClose={() => setOpen(false)} onApply={f => {
            onChange(f)
            setOpen(false)
          }} />}
    </div>
  )
}

function FiltersDialog({
  value,
  accounts,
  statusLabel,
  onClose,
  onApply,
}: {
  value: BankFilters
  accounts: BankAccountRow[]
  statusLabel: (s: StatusFilter) => string
  onClose: () => void
  onApply: (f: BankFilters) => void
}) {
  const t = useTranslations('admin.commerce.financial.bank')
  const [f, setF] = useState(value)
  const set = (patch: Partial<BankFilters>) => setF(prev => ({ ...prev, ...patch }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('filters.title')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={() => onApply({ ...EMPTY_FILTERS, q: value.q, from: value.from, to: value.to })}>
            {t('filters.reset')}
          </FormButton>
          <FormButton type="button" onClick={() => onApply(f)}>
            {t('filters.apply')}
          </FormButton>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-2">
        <FormField label={t('filters.account')}>
          <AdminSelect
            md
            value={f.accountId ?? ''}
            onChange={v => set({ accountId: v || null })}
            options={[{ value: '', label: t('accounts.all') }, ...accounts.map(a => ({ value: a.id, label: accountName(a) }))]}
          />
        </FormField>
        <FormField label={t('filters.status')}>
          <AdminMultiSelect
            commit="live"
            className="w-full"
            ariaLabel={t('filters.status')}
            emptyLabel={t('filters.all')}
            values={statesOf(f.status)}
            onChange={v => set({ status: statusOf(v) })}
            options={MATCH_STATUSES.map(s => ({ value: s, label: statusLabel(s) }))}
          />
        </FormField>
        <FormField label={t('filters.direction')} span={2}>
          <SegmentedControl
            ariaLabel={t('filters.direction')}
            options={[
              { value: 'any', label: t('filters.all') },
              { value: 'in', label: t('filters.in') },
              { value: 'out', label: t('filters.out') },
            ]}
            value={f.direction ?? 'any'}
            onChange={v => set({ direction: v === 'any' ? null : (v as 'in' | 'out') })}
          />
        </FormField>
        <FormField label={t('filters.channel')}>
          <AdminMultiSelect
            commit="live"
            className="w-full"
            ariaLabel={t('filters.channel')}
            emptyLabel={t('filters.anyChannel')}
            values={splitFilterValues(f.channel, { commas: true })}
            onChange={v => set({ channel: joinFilterValues(v) || null })}
            // i18n-keys: admin.commerce.financial.bank.channels.*
            options={BANK_CHANNELS.map(c => ({ value: c, label: t(`channels.${c}`) }))}
          />
        </FormField>
      </div>
    </Dialog>
  )
}
