'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal, Wrench } from 'lucide-react'
import { Dialog, FormButton, FormField, SegmentedControl } from '@/components/admin/kit'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { BANK_CHANNELS, type BankAccountRow, type BankMatchStatus } from '@/lib/finance/bank-reconciliation/types'
import { accountName } from './bank-ui'
import { BankSearch } from './BankSearch'

export type StatusFilter = 'all' | 'open' | BankMatchStatus

export interface BankFilters {
  status: StatusFilter
  q: string
  accountId: string | null
  direction: 'in' | 'out' | null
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

const STATUSES: StatusFilter[] = ['all', 'open', 'unmatched', 'suggested', 'partial', 'matched', 'ignored']
const QUICK: StatusFilter[] = ['all', 'open', 'suggested', 'matched', 'ignored']
const iconBtn = 'relative inline-flex h-control w-8 shrink-0 items-center justify-center rounded-lg border border-border-default bg-surface-elevated text-foreground-secondary hover:bg-surface-secondary'

export function BankFilterRow({ value, onChange, accounts, onTools }: { value: BankFilters; onChange: (f: BankFilters) => void; accounts: BankAccountRow[]; onTools: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const [open, setOpen] = useState(false)
  // i18n-keys: admin.commerce.financial.bank.status.*
  const statusLabel = (s: StatusFilter) => (s === 'all' ? t('filters.all') : s === 'open' ? t('filters.open') : t(`status.${s}`))
  const extra = [value.accountId, value.direction, value.channel, value.from || value.to].filter(Boolean).length + (QUICK.includes(value.status) ? 0 : 1)
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="max-w-full overflow-x-auto">
        <SegmentedControl
          ariaLabel={t('filters.status')}
          options={QUICK.map(s => ({ value: s, label: statusLabel(s) }))}
          value={QUICK.includes(value.status) ? value.status : null}
          onChange={s => onChange({ ...value, status: s })}
        />
      </div>
      <BankSearch value={value.q} onChange={q => onChange({ ...value, q })} accountId={value.accountId} />
      <button type="button" onClick={() => setOpen(true)} aria-label={t('filters.title')} title={t('filters.title')} className={iconBtn}>
        <SlidersHorizontal className="h-4 w-4" />
        {extra > 0 && <span className="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-500 px-1 text-[10px] font-semibold text-white">{extra}</span>}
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
          <FormButton type="button" variant="secondary" onClick={() => onApply({ ...EMPTY_FILTERS, q: value.q })}>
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
          <AdminSelect md value={f.status} onChange={v => set({ status: v as StatusFilter })} options={STATUSES.map(s => ({ value: s, label: statusLabel(s) }))} />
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
          <AdminSelect
            md
            value={f.channel ?? ''}
            onChange={v => set({ channel: v || null })}
            // i18n-keys: admin.commerce.financial.bank.channels.*
            options={[{ value: '', label: t('filters.anyChannel') }, ...BANK_CHANNELS.map(c => ({ value: c, label: t(`channels.${c}`) }))]}
          />
        </FormField>
        <div className="hidden md:block" />
        <FormField label={t('filters.from')}>
          <DatePicker value={f.from} onChange={v => set({ from: v })} max={f.to || undefined} clearable aria-label={t('filters.from')} />
        </FormField>
        <FormField label={t('filters.to')}>
          <DatePicker value={f.to} onChange={v => set({ to: v })} min={f.from || undefined} clearable aria-label={t('filters.to')} />
        </FormField>
      </div>
    </Dialog>
  )
}
