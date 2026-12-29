'use client'

import { useEffect, useId, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Dialog, FormButton, FormField, TextInput, signed } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'
import type { CustomerCard, MergePreview } from '@controller/lib/customers/types'
import BusinessLinks from './BusinessLinks'

// Merge one customer found twice into another: choose who stays and which name, see everything that moves, type the
// other's mail. A pair the "same customer?" list doesn't link gets a plain warning. Undo sits in the past merges list.
// i18n-keys: controller.console.tenants.same.dialog.*

type Load = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; preview: MergePreview }

export function MergeCustomersDialog({ open, customers, onClose, onDone }: { open: boolean; customers: CustomerCard[]; onClose: () => void; onDone: () => void }) {
  const t = useTranslations('controller.console.tenants.same.dialog')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const first = customers[0]?.id ?? ''
  const second = customers[1]?.id ?? ''
  const [main, setMain] = useState(first)
  const [other, setOther] = useState(second)
  const [nameOf, setNameOf] = useState<'main' | 'other'>('main')
  const [typed, setTyped] = useState('')
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [round, setRound] = useState(0)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    setMain(first)
    setOther(second)
    setNameOf('main')
    setTyped('')
  }, [open, first, second])

  useEffect(() => {
    if (!open || !main || !other || main === other) return
    let live = true
    setLoad({ state: 'loading' })
    fetch(`/api/admin/ecom/customers/merge?main=${encodeURIComponent(main)}&other=${encodeURIComponent(other)}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((preview: MergePreview) => live && setLoad({ state: 'ready', preview }))
      .catch(() => live && setLoad({ state: 'failed' }))
    return () => {
      live = false
    }
  }, [open, main, other, round])

  const keep = (id: string) => {
    setMain(id)
    if (id === other) setOther(customers.find(c => c.id !== id)?.id ?? '')
    setNameOf('main')
    setTyped('')
  }
  const p = load.state === 'ready' && load.preview.main.id === main && load.preview.other.id === other ? load.preview : null
  const twoNames = !!p?.main.name && !!p.other.name && p.main.name !== p.other.name
  const name = !p ? null : nameOf === 'other' && twoNames ? p.other.name : p.main.name ?? p.other.name
  const ready = !!p && !p.blocker && typed.trim().toLowerCase() === p.other.email.trim().toLowerCase()

  const close = () => {
    if (pending) return
    onClose()
  }
  const submit = async () => {
    if (!p || !ready) return
    setPending(true)
    try {
      const res = await fetch('/api/admin/ecom/customers/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ main, other, name, confirm: typed.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) {
        toast.success(t('merged', { email: p.other.email, main: p.main.email }))
        onDone()
        return
      }
      if (data.error === 'confirmMismatch') toast.error(t('mismatch', { email: p.other.email }))
      else if (data.error === 'nameInvalid') toast.error(t('nameInvalid'))
      else if (['same', 'merged', 'system', 'bank', 'notFound', 'flagship', 'pending', 'payout'].includes(data.error))
        toast.error(t(`blocked.${data.error}`, { email: p.other.email, name: data.store ?? p.blockedBy ?? '', store: data.store ?? '' }))
      else toast.error(typeof data.error === 'string' ? data.error : t('failed'))
      if (data.error !== 'confirmMismatch') setRound(r => r + 1)
    } catch {
      toast.error(t('networkError'))
    } finally {
      setPending(false)
    }
  }

  const m = p?.moves
  const nothing = !!m && !m.businesses.length && !m.sites.length && !m.walletInr && !m.invoices && !m.conversations && !m.leads
  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      title={t('title')}
      description={t('description')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={close} disabled={pending}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="button" onClick={submit} disabled={!ready} pending={pending} pendingLabel={t('merging')}>
            {t('confirm')}
          </FormButton>
        </>
      }
    >
      <div className="space-y-4 min-w-0">
        <Choice label={t('keep')} options={customers.map(c => ({ value: c.id, label: c.email }))} value={main} onChange={keep} disabled={pending} />
        {customers.length > 2 && (
          <Choice
            label={t('mergeIn')}
            options={customers.filter(c => c.id !== main).map(c => ({ value: c.id, label: c.email }))}
            value={other}
            onChange={id => {
              setOther(id)
              setTyped('')
            }}
            disabled={pending}
          />
        )}
        {load.state === 'loading' && <p className="text-sm text-foreground-secondary">{t('loading')}</p>}
        {load.state === 'failed' && (
          <div className="space-y-3">
            <p className="text-sm text-red-600 dark:text-red-400">{t('loadFailed')}</p>
            <FormButton type="button" variant="secondary" onClick={() => setRound(r => r + 1)}>
              {t('retry')}
            </FormButton>
          </div>
        )}
        {p?.blocker && <p className="text-sm text-red-600 dark:text-red-400 break-words">{t(`blocked.${p.blocker}`, { email: p.other.email, name: p.blockedBy ?? '', store: '' })}</p>}
        {p && !p.blocker && !p.matched && <p className="text-sm text-amber-700 dark:text-amber-400">{t('unmatched')}</p>}
        {p && m && !p.blocker && (
          <>
            {twoNames && (
              <Choice
                label={t('name')}
                options={[
                  { value: 'main', label: p.main.name! },
                  { value: 'other', label: p.other.name! },
                ]}
                value={nameOf}
                onChange={v => setNameOf(v)}
                disabled={pending}
              />
            )}
            <section className="rounded-lg border border-border-default p-3 min-w-0">
              <h3 className="text-sm font-semibold text-foreground break-all">{t('moves', { email: p.main.email })}</h3>
              {nothing ? (
                <p className="mt-1.5 text-sm text-foreground-secondary">{t('nothingMoves')}</p>
              ) : (
                <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm text-foreground-secondary">
                  {m.businesses.length > 0 && (
                    <li>
                      {t('businesses', { count: m.businesses.length })} <BusinessLinks list={m.businesses} />
                    </li>
                  )}
                  {m.sites.map(s => (
                    <li key={s.slug} className="break-all">{t('site', { name: s.name })}</li>
                  ))}
                  {m.walletInr > 0 && <li>{t('wallet', { amount: signed(m.walletInr) })}</li>}
                  {m.invoices > 0 && <li>{t('invoices', { count: m.invoices, amount: signed(m.invoicedInr) })}</li>}
                  {m.conversations > 0 && <li>{t('conversations', { count: m.conversations })}</li>}
                  {m.leads > 0 && <li>{t('leads', { count: m.leads })}</li>}
                </ul>
              )}
            </section>
            <ul className="list-disc space-y-1 ps-5 text-sm text-foreground-secondary">
              {m.shared.length > 0 && <li className="break-all">{t('shared', { names: m.shared.map(b => b.name).join(', ') })}</li>}
              {p.phoneMoves && p.other.phone && <li className="break-all">{t('phone', { phone: p.other.phone })}</li>}
              {p.stays > 0 && <li className="break-all">{t('stays', { count: p.stays, email: p.other.email })}</li>}
              <li className="break-all">{t('signIn', { email: p.other.email, main: p.main.email })}</li>
              <li>{t('signedOut')}</li>
            </ul>
            <FormField label={t('typeToConfirm', { email: p.other.email })} htmlFor="merge-customers-confirm">
              <TextInput id="merge-customers-confirm" value={typed} onChange={e => setTyped(e.target.value)} placeholder={p.other.email} autoComplete="off" spellCheck={false} disabled={pending} />
            </FormField>
          </>
        )}
      </div>
    </Dialog>
  )
}

/** One option per line, so long mail addresses and names wrap instead of scrolling sideways on a phone. */
function Choice<T extends string>({ label, options, value, onChange, disabled }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="min-w-0">
      <p id={id} className="mb-1.5 text-xs font-medium text-foreground-secondary">
        {label}
      </p>
      <div role="radiogroup" aria-labelledby={id} className="space-y-1.5">
        {options.map(o => {
          const on = o.value === value
          return (
            <label
              key={o.value}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm [overflow-wrap:anywhere] ${on ? 'border-accent-500 text-foreground' : 'border-border-default text-foreground-secondary'} ${disabled ? 'opacity-50' : 'cursor-pointer'}`}
            >
              <input type="radio" name={id} checked={on} disabled={disabled} onChange={() => onChange(o.value)} className="shrink-0 accent-accent-600" />
              <span className="min-w-0">{o.label}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}
