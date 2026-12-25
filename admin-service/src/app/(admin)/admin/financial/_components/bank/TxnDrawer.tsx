'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { Ban, Receipt, RotateCcw, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, badgeCls, Banner, Field, Fields, FormButton, FormField, TableSkeleton, TextArea, useActionToast } from '@/components/admin/kit'
import { useFocusTrap, useScrollLock } from '@/components/admin/kit/dialog'
import AdminSelect from '@/components/admin/AdminSelect'
import { useOverviewData } from '@/components/admin/overview/kit'
import { BANK_CATEGORIES, type BankTxnDetail } from '@/lib/finance/bank-reconciliation/types'
import { STATUS_TONE, amountCls, amountOf, errorKey, isCredit, rupees, useDay } from './bank-ui'
import { LinkPanel } from './LinkPanel'
import { ExpenseForm } from './ExpenseForm'

/** Right-hand drawer for one bank line: what it is, what it is linked to, and what to do with it. */
export function TxnDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  return id ? <Drawer key={id} id={id} onClose={onClose} onChanged={onChanged} /> : null
}

function Drawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  useScrollLock(true)
  useFocusTrap(true, panel)
  const detail = useOverviewData<BankTxnDetail>(`/api/admin/financial/bank/transactions/${id}`)
  const [line, setLine] = useState<BankTxnDetail | null>(null)
  const day = useDay()

  useEffect(() => {
    if (detail.data) setLine(detail.data)
  }, [detail.data])

  const applied = (next: BankTxnDetail | null) => {
    if (next) setLine(next)
    onChanged()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[1000]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={e => {
        if (e.key !== 'Escape' || (e.target as HTMLElement).getAttribute?.('aria-expanded') === 'true') return
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div ref={panel} tabIndex={-1} className="absolute inset-y-0 end-0 flex w-full flex-col bg-surface outline-none md:max-w-[560px] md:rounded-s-2xl md:shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-border-default px-5 pb-3 pt-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-foreground">
              {t('drawer.title')}
            </h2>
            {line && (
              <p className="mt-0.5 truncate text-xs text-foreground-muted">
                {day(line.txnDate)} · {line.accountLabel}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={t('drawer.close')} title={t('drawer.close')} className="inline-flex h-control w-control shrink-0 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-secondary">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="flex-1 space-y-5 max-md:space-y-4 overflow-y-auto px-5 py-4">
          {!line ? detail.error ? <Banner ok={false}>{t(errorKey(detail.error))}</Banner> : <TableSkeleton rows={6} cols={2} /> : <Body line={line} onChanged={applied} />}
        </div>
      </div>
    </div>,
    document.body
  )
}

function Body({ line, onChanged }: { line: BankTxnDetail; onChanged: (next: BankTxnDetail | null) => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const day = useDay()
  const credit = isCredit(line)
  const amount = amountOf(line)
  return (
    <>
      <div className="rounded-xl border border-border-default bg-surface-elevated p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs text-foreground-muted">{credit ? t('drawer.in') : t('drawer.out')}</p>
            <p className={`text-2xl font-bold tabular-nums ${amountCls(credit)}`}>{rupees(amount)}</p>
          </div>
          {/* i18n-keys: admin.commerce.financial.bank.status.* */}
          <span className={badgeCls(STATUS_TONE[line.status])}>{t(`status.${line.status}`)}</span>
        </div>
        {line.matchedPaise > 0 && line.matchedPaise < amount && <p className="mt-1 text-xs text-foreground-secondary">{t('drawer.matched', { matched: rupees(line.matchedPaise), amount: rupees(amount) })}</p>}
        <p className="mt-3 text-sm text-foreground [overflow-wrap:anywhere]">{line.description}</p>
      </div>
      <Fields cols={2}>
        <Field label={t('drawer.party')} value={line.counterparty} />
        {/* i18n-keys: admin.commerce.financial.bank.channels.* */}
        <Field label={t('drawer.channel')} value={t(`channels.${line.channel}`)} />
        <Field label={t('drawer.utr')} value={line.utr} copy={line.utr ?? undefined} mono />
        <Field label={t('drawer.reference')} value={line.reference} mono />
        <Field label={t('drawer.vpa')} value={line.counterpartyVpa} mono />
        <Field label={t('drawer.valueDate')} value={line.valueDate ? day(line.valueDate) : null} />
        <Field label={t('drawer.balance')} value={line.balancePaise != null ? rupees(line.balancePaise) : null} />
        <Field label={t('drawer.file')} value={line.importFile} />
      </Fields>
      <LinkPanel line={line} onChanged={onChanged} />
      <Actions line={line} onChanged={onChanged} />
    </>
  )
}

function Actions({ line, onChanged }: { line: BankTxnDetail; onChanged: (next: BankTxnDetail | null) => void }) {
  const t = useTranslations('admin.commerce.financial.bank')
  const canWrite = useCanWrite('financial:write')
  const toast = useActionToast()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(line.note ?? '')
  const [expense, setExpense] = useState(false)
  const linked = line.links.length > 0
  const open = amountOf(line) - line.matchedPaise
  const canExpense = !isCredit(line) && open > 0 && !line.category && line.status !== 'ignored'

  async function patch(body: Record<string, unknown>, done: string) {
    setBusy(true)
    const r = await api<BankTxnDetail>(`/api/admin/financial/bank/transactions/${line.id}`, { method: 'PATCH', json: body })
    setBusy(false)
    if (!r.ok) return toast.error(t(errorKey(r.data.error)))
    toast.success(done)
    onChanged(r.data)
  }

  if (!canWrite) return line.note ? <Field label={t('drawer.note')} value={line.note} /> : null
  return (
    <section className="space-y-4 border-t border-border-default pt-4">
      <FormField label={t('drawer.category')} hint={linked ? t('drawer.categoryLinked') : line.categoryAuto && line.category ? t('drawer.categoryAuto') : undefined}>
        <AdminSelect
          md
          disabled={busy || linked}
          value={line.category ?? ''}
          onChange={v => patch({ category: v || null }, t('drawer.categorySaved'))}
          // i18n-keys: admin.commerce.financial.bank.categories.*
          options={[{ value: '', label: t('drawer.categoryNone') }, ...BANK_CATEGORIES.map(c => ({ value: c, label: t(`categories.${c}`) }))]}
        />
      </FormField>
      <FormField label={t('drawer.note')}>
        <TextArea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000} placeholder={t('drawer.notePlaceholder')} />
      </FormField>
      <div className="flex flex-wrap justify-end gap-2">
        {note !== (line.note ?? '') && (
          <FormButton type="button" variant="secondary" pending={busy} onClick={() => patch({ note: note.trim() || null }, t('drawer.noteSaved'))}>
            {t('drawer.saveNote')}
          </FormButton>
        )}
        {line.status === 'ignored' ? (
          <FormButton type="button" variant="secondary" icon={RotateCcw} pending={busy} onClick={() => patch({ ignored: false }, t('drawer.unignored'))}>
            {t('drawer.unignore')}
          </FormButton>
        ) : (
          !linked && (
            <FormButton type="button" variant="secondary" icon={Ban} pending={busy} onClick={() => patch({ ignored: true }, t('drawer.ignored'))}>
              {t('drawer.ignore')}
            </FormButton>
          )
        )}
        {canExpense && !expense && (
          <FormButton type="button" icon={Receipt} onClick={() => setExpense(true)}>
            {t('drawer.expense')}
          </FormButton>
        )}
      </div>
      {expense && canExpense && (
        <ExpenseForm
          line={line}
          open={open}
          onCancel={() => setExpense(false)}
          onDone={next => {
            setExpense(false)
            onChanged(next)
          }}
        />
      )}
    </section>
  )
}
