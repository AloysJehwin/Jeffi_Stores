'use client'

import { Fragment, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Trash2 } from 'lucide-react'
import { Dialog, FormButton, FormField, TextInput, signed } from '@/components/admin/kit'
import { ActionButton } from '@/components/admin/kit/actions'
import { useActionToast } from '@/components/admin/kit/toast'
import type { DeletePreview } from '@controller/lib/customers/types'

// Delete for a customer without a store (a Showcase site, Messaging or Documents): lists what goes and what stays
// (invoices and payments), money in the wallet needs its own tick, the name is typed to confirm.
// i18n-keys: controller.console.tenantDetail.deleteCustomer.*

type Load = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; preview: DeletePreview }

export function DeleteCustomerDialog({ open, tenantId, onClose, onDone }: { open: boolean; tenantId: string; onClose: () => void; onDone: (recordRemoved: boolean) => void }) {
  const t = useTranslations('controller.console.tenantDetail.deleteCustomer')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [round, setRound] = useState(0)
  const [typed, setTyped] = useState('')
  const [walletOk, setWalletOk] = useState(false)
  const [pending, setPending] = useState(false)
  const url = `/api/admin/ecom/customers/${tenantId}/delete`

  useEffect(() => {
    if (!open) return
    let live = true
    setLoad({ state: 'loading' })
    setWalletOk(false)
    fetch(url)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((preview: DeletePreview) => live && setLoad({ state: 'ready', preview }))
      .catch(() => live && setLoad({ state: 'failed' }))
    return () => {
      live = false
    }
  }, [open, url, round])

  const p = load.state === 'ready' ? load.preview : null
  const canRun = !!p && !p.blocker && p.pending
  const ready = canRun && typed.trim() === p.slug && (p.walletInr === 0 || walletOk)

  const close = () => {
    if (pending) return
    setTyped('')
    onClose()
  }
  const submit = async () => {
    if (!p || !ready) return
    setPending(true)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: typed.trim(), walletAckInr: p.walletInr > 0 ? p.walletInr : null }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) {
        toast.success(t(data.recordRemoved ? 'deletedAll' : 'deleted', { slug: p.slug }))
        setTyped('')
        onDone(!!data.recordRemoved)
        return
      }
      if (data.error === 'nameMismatch') toast.error(t('mismatch', { slug: p.slug }))
      else if (data.error === 'walletNotAcknowledged') toast.error(t('walletChanged'))
      else if (data.error === 'stepFailed') toast.error(t('stopped'))
      else if (data.error === 'blocked') toast.error(t(`blocked.${data.blocker as string}`))
      else toast.error(typeof data.error === 'string' ? data.error : t('failed'))
      if (data.error !== 'nameMismatch') setRound(r => r + 1)
    } catch {
      toast.error(t('networkError'))
    } finally {
      setPending(false)
    }
  }

  const slug = p?.slug ?? ''
  return (
    <Dialog
      open={open}
      onClose={close}
      title={p?.closed && p.pending ? t('titleResume', { slug }) : t('title', { slug })}
      description={t('description')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={close} disabled={pending}>
            {tc('actions.cancel')}
          </FormButton>
          {canRun && (
            <FormButton type="button" onClick={submit} disabled={!ready} pending={pending} pendingLabel={t('deleting')} className="!bg-red-600 hover:!bg-red-700">
              {p.closed ? t('finish') : t('confirm')}
            </FormButton>
          )}
        </>
      }
    >
      {load.state === 'loading' && <p className="text-sm text-foreground-secondary">{t('loading')}</p>}
      {load.state === 'failed' && (
        <div className="space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400">{t('loadFailed')}</p>
          <FormButton type="button" variant="secondary" onClick={() => setRound(r => r + 1)}>
            {t('retry')}
          </FormButton>
        </div>
      )}
      {p && p.blocker && <p className="text-sm text-red-600 dark:text-red-400">{t(`blocked.${p.blocker}`)}</p>}
      {p && !p.blocker && !p.pending && <p className="text-sm text-foreground-secondary">{t('nothingLeft')}</p>}
      {p && canRun && (
        <div className="space-y-4 min-w-0">
          <Section title={t('goes')}>
            {p.goes.sites.map(s => (
              <Fragment key={s.slug}>
                <li className="break-all">
                  {t('site', { host: s.host })}
                  {s.domains.length > 0 && <> {t('siteDomains', { domains: s.domains.join(', ') })}</>}
                </li>
                {s.enquiries > 0 && <li className="break-all">{t('siteEnquiries', { count: s.enquiries, host: s.host })}</li>}
              </Fragment>
            ))}
            {p.goes.subscriptions > 0 && <li>{t('subscriptions')}</li>}
            {p.goes.keys > 0 && <li>{t('keys', { count: p.goes.keys })}</li>}
            {p.goes.logins > 0 && <li>{t('logins', { count: p.goes.logins })}</li>}
            {p.goes.templates > 0 && <li>{t('templates', { count: p.goes.templates })}</li>}
            {p.goes.numbers.length > 0 && <li className="break-all">{t('numbers', { list: p.goes.numbers.join(', ') })}</li>}
            {p.goes.messages > 0 && <li>{t('messages', { count: p.goes.messages })}</li>}
            {p.goes.documents > 0 && <li>{t('documents', { count: p.goes.documents })}</li>}
            <li>{t(p.recordGoes ? 'recordGoes' : 'closes')}</li>
          </Section>
          {!p.recordGoes && (
            <Section title={t('stays')}>
              {p.stays.invoices > 0 && <li>{t('invoices', { count: p.stays.invoices, amount: signed(p.stays.invoicedInr) })}</li>}
              {p.stays.payments > 0 && <li>{t('payments', { count: p.stays.payments, amount: signed(p.stays.paidInr) })}</li>}
              {p.stays.domains > 0 && <li>{t('domains', { count: p.stays.domains })}</li>}
              {p.stays.papers > 0 && <li>{t('papers', { count: p.stays.papers })}</li>}
              <li>{t('record')}</li>
            </Section>
          )}
          {p.walletInr > 0 && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm text-foreground cursor-pointer">
              <input type="checkbox" checked={walletOk} onChange={e => setWalletOk(e.target.checked)} disabled={pending} className="mt-0.5 w-4 h-4 shrink-0 accent-accent-600" />
              <span>{t('walletTick', { amount: signed(p.walletInr) })}</span>
            </label>
          )}
          <FormField label={t('typeToConfirm', { slug })} htmlFor="delete-customer-confirm">
            <TextInput id="delete-customer-confirm" value={typed} onChange={e => setTyped(e.target.value)} placeholder={slug} autoComplete="off" spellCheck={false} disabled={pending} />
          </FormField>
        </div>
      )}
    </Dialog>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border-default p-3 min-w-0">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <ul className="mt-1.5 list-disc space-y-1 ps-5 text-sm text-foreground-secondary">{children}</ul>
    </section>
  )
}

/** Top-right Delete on the page of a customer without a store; a page whose record went too goes back to the list. */
export default function DeleteCustomerButton({ tenantId, afterHref = '/tenants?tab=list' }: { tenantId: string; afterHref?: string }) {
  const t = useTranslations('controller.console.tenantDetail.deleteCustomer')
  const router = useRouter()
  const [open, setOpen] = useState(false)
  return (
    <>
      {/* Not the page's main action: on a phone a row of "…", named in words. */}
      <span data-fold-always="" className="inline-flex">
        <ActionButton action={{ label: t('button'), icon: Trash2, danger: true, onClick: () => setOpen(true), compact: true, scope: 'ecom_customers:write' }} />
      </span>
      <DeleteCustomerDialog
        open={open}
        tenantId={tenantId}
        onClose={() => setOpen(false)}
        onDone={recordRemoved => {
          setOpen(false)
          if (recordRemoved) router.push(afterHref)
          else router.refresh()
        }}
      />
    </>
  )
}
