'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { Check, CheckCircle2, Clock, Copy, ExternalLink, Loader2, Paperclip, Wallet, X, XCircle } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { currencyDigits, ibanIn, readTypedAmount, shownAccount, typedAmount } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useShopperPrices } from '@/components/visitor/useShopperPrices'
import LocaleLink from '@/components/i18n/LocaleLink'
import DatePicker from '@/components/ui/DatePicker'
import { METHOD_FIELDS, methodNotes, payeeLabelKey, type PayeeField, type PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { normalizeReference, REFERENCE_MAX, referenceOk } from '@/lib/payments/manual-methods/reference'
import { BankTransferLoading } from './BankTransferClient'

/** GET /api/orders/[id]/manual-payment. */
export interface ManualPayView {
  order: { id: string; number: string; total: number; currency?: string; status: string; paymentStatus: string }
  /** Payee details are blank once the order is no longer waiting for the money. */
  method: PublicManualMethod | null
  proof: {
    status: 'pending' | 'approved' | 'rejected'
    reference: string
    amount: number
    paidOn: string
    rejectReason: string | null
    files: number
    submittedAt: string
  } | null
  canSubmit: boolean
  limits: { files: number; bytes: number }
  /** A QR code of ours with the order's amount, when the owner put up none (SEPA, Pix, PromptPay, PayNow). */
  qr?: PayCode
  /** The order number as the method's format takes it, when that differs. */
  reference?: string
}

export interface PayCode {
  kind: string
  /** A PNG data URL. */
  image: string
  /** Pix's code as text, to paste into a banking app. */
  copy?: { label: string; text: string }
}

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'
const btnPrimary = 'ui-btn inline-flex min-h-11 max-md:min-h-control w-full items-center justify-center gap-2 rounded-lg bg-accent-500 px-4 py-1 text-center text-sm font-semibold text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50'
const btnGhost = 'ui-btn inline-flex min-h-11 max-md:min-h-control w-full items-center justify-center gap-2 rounded-lg border border-border-default px-4 py-1 text-center text-sm font-medium text-foreground hover:bg-surface-secondary'
const frame = 'ui-card mx-auto w-full max-w-lg rounded-xl border border-border-default bg-surface-elevated'
const field = 'h-11 max-md:h-control w-full rounded-lg border border-border-secondary bg-surface px-3 text-sm text-foreground placeholder:text-foreground-muted focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent-500'
const label = 'mb-1 block text-sm font-medium text-foreground-secondary'

// The shopper's own calendar day: they may pay from anywhere.
const today = () => new Date().toLocaleDateString('en-CA')

export function useManualPay(orderId: string, headers?: Record<string, string>) {
  const t = useTranslations('checkout')
  const [view, setView] = useState<ManualPayView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const url = `/api/orders/${encodeURIComponent(orderId)}/manual-payment`
  const reload = useCallback(async () => {
    try {
      const res = await fetch(url, { credentials: 'include', cache: 'no-store', headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('bankTransfer.loadFailed'))
      setView(data as ManualPayView)
      setError(null)
    } catch (e: any) {
      setError(e?.message || t('bankTransfer.loadFailed'))
    }
    // `headers` and `t` are stable for a page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  useEffect(() => {
    void reload()
  }, [reload])
  return { view, error, reload, url }
}

/** Where to send the money: the payee details the owner typed, a payment link, a QR code and instructions. */
export function ManualMethodDetails({ method, amount, orderNumber, code }: { method: PublicManualMethod; amount?: { text: string; raw: string }; orderNumber?: string; code?: PayCode }) {
  const t = useTranslations('checkout')
  const prices = useShopperPrices()
  const notes = useStoreIsIndia() ? [] : methodNotes(method.type)
  const [copied, setCopied] = useState<string | null>(null)
  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      setTimeout(() => setCopied(null), 1500)
    } catch {}
  }
  const row = (key: string, name: string, value: string | undefined, raw = value) =>
    value ? (
      <div key={key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
        <dt className="shrink-0 text-sm text-foreground-muted">{name}</dt>
        <dd className="flex min-w-0 max-w-full items-center gap-2">
          <span className="min-w-0 break-all text-end text-sm font-semibold text-foreground">{value}</span>
          <button
            type="button"
            onClick={() => copy(key, raw ?? value)}
            aria-label={copied === key ? t('bankTransfer.copied') : t('bankTransfer.copy', { label: name })}
            className="ui-btn relative hit-44 inline-flex h-control w-control shrink-0 items-center justify-center rounded-md border border-border-default text-foreground-secondary hover:bg-surface-secondary"
          >
            {copied === key ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </dd>
      </div>
    ) : null
  // i18n-keys: checkout.manualPay.fields.*
  const fieldLabel = (f: PayeeField) => t(`manualPay.fields.${payeeLabelKey(method.type, f)}`)
  // An IBAN in capitals in groups of four, copied without the spaces.
  const rows = METHOD_FIELDS[method.type].map(f => {
    const iban = f === 'account' ? ibanIn(method.payee[f]) : null
    return iban ? row(f, fieldLabel(f), shownAccount(iban), iban) : row(f, fieldLabel(f), method.payee[f])
  })
  if (amount) rows.push(row('amount', t('manualPay.amountLabel'), amount.text, amount.raw))
  // Outside India the payer may hold several currencies: name the one to send.
  if (amount && !prices.rupees) rows.push(row('currency', t('manualPay.currencyLabel'), prices.currency))
  if (orderNumber) rows.push(row('order', t('bankTransfer.remarkLabel'), orderNumber))
  if (code?.copy) rows.push(row('pix', t('manualPay.pixCopy'), `${code.copy.text.slice(0, 24)}…`, code.copy.text))
  // The owner's QR wins; ours carries the amount.
  const qrSrc = method.qrUrl || code?.image
  return (
    <div className="space-y-3">
      {rows.some(Boolean) && <dl className="divide-y divide-border-default rounded-lg border border-border-default px-3">{rows}</dl>}
      {orderNumber && <p className="text-sm text-foreground-secondary">{t('manualPay.orderRef', { number: orderNumber })}</p>}
      {(method.link || qrSrc) && (
        <div className="flex flex-wrap items-center gap-4">
          {qrSrc && (
            // eslint-disable-next-line @next/next/no-img-element -- theme-exempt: a QR code needs a white ground to scan
            <img src={qrSrc} alt={t('manualPay.qrAlt', { method: method.name })} width={176} height={176} className="ui-media h-44 w-44 shrink-0 rounded-lg border border-border-default bg-white object-contain p-2" />
          )}
          {!method.qrUrl && code && <p className="min-w-0 flex-1 text-xs text-foreground-muted">{t('manualPay.codeHint')}</p>}
          {method.link && (
            <a href={method.link} target="_blank" rel="noopener noreferrer" className={`${btnGhost} sm:w-auto`}>
              <ExternalLink className="h-4 w-4" aria-hidden />
              {t('manualPay.openLink')}
            </a>
          )}
        </div>
      )}
      {method.instructions && <p dir="auto" className="whitespace-pre-line break-words text-sm text-foreground-secondary">{method.instructions}</p>}
      {notes.map(n => (
        // i18n-keys: checkout.manualPay.notes.*
        <p key={n} className="text-sm text-foreground-secondary">{t(`manualPay.notes.${n}`)}</p>
      ))}
    </div>
  )
}

/** One screen: where to pay with the order's manual method, and the record the store checks. */
export default function ManualPayClient({ orderId, orderHref, headers }: { orderId: string; orderHref: string; headers?: Record<string, string> }) {
  const t = useTranslations('checkout')
  const tc = useTranslations('common')
  const locale = useLocale()
  const f = useStoreFormatters()
  const isIndia = useStoreIsIndia()
  const prices = useShopperPrices()
  const { view, error, reload, url } = useManualPay(orderId, headers)
  const uid = useId()
  const [files, setFiles] = useState<File[]>([])
  const [reference, setReference] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  const [paidOn, setPaidOn] = useState(today)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const viewOrder = (primary: boolean) => (
    <LocaleLink href={orderHref} className={primary ? btnPrimary : btnGhost}>
      {t('bankTransfer.viewOrder')}
    </LocaleLink>
  )

  if (!view) {
    if (!error) return <BankTransferLoading />
    return (
      <Panel icon={<XCircle className="h-6 w-6 text-red-500" aria-hidden />} title={t('bankTransfer.loadFailed')}>
        <p className="break-words text-sm text-foreground-secondary">{error}</p>
        <button type="button" onClick={() => void reload()} className={btnGhost}>
          {tc('actions.retry')}
        </button>
        {viewOrder(true)}
      </Panel>
    )
  }

  const { order, method, proof, limits } = view
  const total = f.money(order.total)
  // Copied and filled in as the page writes money, in the order's currency's digits: none for yen.
  const currency = order.currency ?? prices.currency
  const plain = typedAmount(order.total, currency, locale)

  if (order.paymentStatus === 'paid' || proof?.status === 'approved') {
    return (
      <Panel icon={<CheckCircle2 className="h-6 w-6 text-green-600 dark:text-green-400" aria-hidden />} title={t('bankTransfer.paidTitle')}>
        <p className="text-sm text-foreground-secondary">{t('bankTransfer.paidBody', { number: order.number })}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  if (proof?.status === 'pending') {
    const sent = [proof.reference, f.money(proof.amount), f.date(proof.paidOn)].filter(Boolean).join(' · ')
    return (
      <Panel icon={<Clock className="h-6 w-6 text-amber-500" aria-hidden />} title={t('bankTransfer.pendingTitle')}>
        <p className="text-sm text-foreground-secondary">{t('bankTransfer.pendingBody', { number: order.number })}</p>
        <p className="break-all text-sm text-foreground">{sent}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  if (!view.canSubmit || !method) {
    return (
      <Panel icon={<XCircle className="h-6 w-6 text-foreground-muted" aria-hidden />} title={t('bankTransfer.closedTitle')}>
        <p className="text-sm text-foreground-secondary">{method ? t('bankTransfer.closedBody') : t('manualPay.unavailable')}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return
    const next = [...files, ...Array.from(list)]
    if (next.reduce((n, file) => n + file.size, 0) > limits.bytes) return setFormError(t('bankTransfer.errors.fileSize'))
    if (next.length > limits.files) return setFormError(t('bankTransfer.errors.files'))
    setFormError(null)
    setFiles(next)
  }

  // Abroad one rule for a reference (reference.ts); an Indian store takes what it always took.
  const ref = isIndia ? reference.trim() : normalizeReference(reference)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (method.requireReference && !ref) return setFormError(t('manualPay.errors.reference'))
    if (ref && !isIndia && !referenceOk(ref)) return setFormError(t('manualPay.errors.referenceFormat'))
    if (!ref && !files.length) return setFormError(t('manualPay.errors.referenceOrFile'))
    if (method.requireScreenshot && !files.length) return setFormError(t('bankTransfer.errors.files'))
    const paid = amount === null ? order.total : readTypedAmount(amount, currency, locale)
    if (!paid) return setFormError(t('bankTransfer.errors.amount'))
    if (!paidOn || paidOn > today()) return setFormError(t('bankTransfer.errors.date'))
    setBusy(true)
    setFormError(null)
    try {
      const body = new FormData()
      for (const file of files) body.append('files', file)
      body.append('reference', ref)
      body.append('amount', paid.toFixed(currencyDigits(currency)))
      body.append('paidOn', paidOn)
      const res = await fetch(url, { method: 'POST', credentials: 'include', headers, body })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('bankTransfer.errors.failed'))
      setFiles([])
      await reload()
    } catch (err: any) {
      setFormError(err?.message || t('bankTransfer.errors.failed'))
    } finally {
      setBusy(false)
    }
  }

  const sizeMb = Math.round(limits.bytes / (1024 * 1024))
  return (
    <div className={frame}>
      <div className="flex items-center gap-2 border-b border-border-default px-4 py-3 sm:px-6">
        <Wallet className="h-5 w-5 shrink-0 text-foreground-muted" aria-hidden />
        <h1 className="ui-heading min-w-0 break-words text-sm font-semibold text-foreground">{t('manualPay.title', { method: method.name })}</h1>
      </div>

      <div className="space-y-5 p-4 sm:p-6">
        {proof?.status === 'rejected' && (
          <div role="alert" className="ui-card rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300">
            <p className="font-semibold">{t('bankTransfer.rejectedTitle')}</p>
            {proof.rejectReason && <p className="break-words">{t('bankTransfer.rejectedBody', { reason: proof.rejectReason })}</p>}
            <p>{t('bankTransfer.rejectedNext')}</p>
          </div>
        )}

        <div className="text-center">
          <p className="text-xs text-foreground-muted">{t('manualPay.amountLabel')}</p>
          <p className="text-3xl font-bold tabular-nums text-foreground">{total}</p>
        </div>

        <ManualMethodDetails method={method} amount={{ text: total, raw: plain }} orderNumber={view.reference ?? order.number} code={view.qr} />

        <form onSubmit={submit} className="space-y-3" noValidate>
          <h2 className="ui-heading text-sm font-semibold text-foreground">{t('manualPay.recordTitle')}</h2>

          <div>
            <label htmlFor={`${uid}-ref`} className={label}>
              {method.requireReference ? t('manualPay.referenceLabel') : t('manualPay.referenceOptional')}
            </label>
            <input id={`${uid}-ref`} value={reference} onChange={e => setReference(e.target.value)} maxLength={isIndia ? 100 : REFERENCE_MAX} autoComplete="off" spellCheck={false} aria-describedby={`${uid}-ref-hint`} className={`ui-input ${field} font-mono`} />
            <p id={`${uid}-ref-hint`} className="mt-1 text-xs text-foreground-muted">{t('manualPay.referenceHint', { method: method.name })}</p>
          </div>
          {/* Side by side while the date's words fit ("26 de dez. de 2026"), else one below the other. */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[8rem] flex-1">
              <label htmlFor={`${uid}-amount`} className={label}>
                {t('manualPay.amountField')}
              </label>
              <input id={`${uid}-amount`} value={amount ?? plain} onChange={e => setAmount(e.target.value)} inputMode="decimal" autoComplete="off" className={`ui-input ${field} tabular-nums`} />
            </div>
            <div className="min-w-fit flex-1">
              <label htmlFor={`${uid}-date`} className={label}>
                {t('manualPay.dateLabel')}
              </label>
              <DatePicker id={`${uid}-date`} className="w-full" triggerClassName={`ui-input ${field} max-md:text-[16px]`} value={paidOn} max={today()} onChange={setPaidOn} />
            </div>
          </div>

          <div>
            <p className="mb-1 text-xs text-foreground-muted">
              {t(method.requireScreenshot ? 'manualPay.filesRequired' : 'manualPay.filesOptional', { max: limits.files, size: sizeMb })}
            </p>
            <div className="rounded-lg focus-within:ring-2 focus-within:ring-accent-500">
              <label htmlFor={`${uid}-files`} className={`${btnGhost} cursor-pointer border-dashed`}>
                <Paperclip className="h-4 w-4" aria-hidden />
                {t('bankTransfer.addFiles')}
              </label>
              <input
                id={`${uid}-files`}
                type="file"
                multiple
                accept={ACCEPT}
                className="sr-only"
                onChange={e => {
                  addFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>
            {files.length > 0 && (
              <ul className="mt-2 space-y-1">
                {files.map((file, i) => (
                  <li key={`${file.name}-${i}`} className="flex items-center justify-between gap-2 rounded-md bg-surface-secondary px-3 py-1.5 text-sm text-foreground">
                    <span className="min-w-0 truncate" title={file.name}>{file.name}</span>
                    <button
                      type="button"
                      onClick={() => setFiles(files.filter((_, n) => n !== i))}
                      aria-label={t('bankTransfer.removeFile', { name: file.name })}
                      className="relative hit-44 inline-flex h-control w-control shrink-0 items-center justify-center text-foreground-muted hover:text-foreground"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {formError && (
            <p role="alert" className="ui-card rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300">
              {formError}
            </p>
          )}

          <button type="submit" disabled={busy} className={btnPrimary}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {busy ? t('bankTransfer.submitting') : t('manualPay.submit')}
          </button>
        </form>

        <p className="text-center text-xs text-foreground-muted">{t('bankTransfer.later')}</p>
        {viewOrder(false)}
      </div>
    </div>
  )
}

function Panel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className={`${frame} space-y-4 p-4 text-center sm:p-8`}>
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-secondary">{icon}</div>
      <h1 className="ui-heading text-lg font-semibold text-foreground">{title}</h1>
      {children}
    </div>
  )
}
