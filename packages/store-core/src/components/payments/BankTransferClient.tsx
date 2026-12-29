'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import { Check, CheckCircle2, Clock, Copy, Landmark, Loader2, Paperclip, X, XCircle } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, TIME_ZONE, readTypedAmount, typedAmount, zonedToday } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import DatePicker from '@/components/ui/DatePicker'

/** GET /api/orders/[id]/bank-transfer. */
export interface BankTransferView {
  /** Set when the transfer goes through Razorpay: no bank details or proof, the money confirms itself. */
  via?: 'razorpay'
  order: { id: string; number: string; total: number; status: string; paymentStatus: string }
  bank: { holder: string; accountNumber: string; ifsc: string; bankName: string; branch: string; instructions: string } | null
  proof: {
    status: 'pending' | 'approved' | 'rejected'
    utr: string
    amount: number
    paidOn: string
    rejectReason: string | null
    files: number
    submittedAt: string
  } | null
  canSubmit: boolean
  limits: { files: number; bytes: number }
}

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'
const btnPrimary = 'ui-btn inline-flex min-h-11 max-md:min-h-control w-full items-center justify-center gap-2 rounded-lg bg-accent-500 px-4 py-1 text-center text-sm font-semibold text-white hover:bg-accent-600 disabled:cursor-not-allowed disabled:opacity-50'
const btnGhost = 'ui-btn inline-flex min-h-11 max-md:min-h-control w-full items-center justify-center gap-2 rounded-lg border border-border-default px-4 py-1 text-center text-sm font-medium text-foreground hover:bg-surface-secondary'
const frame = 'ui-card mx-auto w-full max-w-lg rounded-xl border border-border-default bg-surface-elevated'
const field = 'ui-input h-11 max-md:h-control w-full rounded-lg border border-border-secondary bg-surface px-3 text-sm text-foreground placeholder:text-foreground-muted focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent-500'
const label = 'mb-1 block text-sm font-medium text-foreground-secondary'


export function useBankTransfer(orderId: string, headers?: Record<string, string>) {
  const t = useTranslations('checkout')
  const [view, setView] = useState<BankTransferView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const url = `/api/orders/${encodeURIComponent(orderId)}/bank-transfer`
  const reload = useCallback(async () => {
    try {
      const res = await fetch(url, { credentials: 'include', cache: 'no-store', headers })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('bankTransfer.loadFailed'))
      setView(data as BankTransferView)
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

/** One screen: where to send the money, and the proof the store checks it against. */
export default function BankTransferClient({ orderId, orderHref, headers }: { orderId: string; orderHref: string; headers?: Record<string, string> }) {
  const t = useTranslations('checkout')
  const tc = useTranslations('common')
  const locale = useLocale()
  const f = useStoreFormatters()
  const region = useStoreConfig().region
  const currency = region?.currency || DEFAULT_CURRENCY
  // The transfer date is picked on the store's calendar, which the server checks it against.
  const zone = region?.timeZone || TIME_ZONE
  const today = () => zonedToday(zone)
  const { view, error, reload, url } = useBankTransfer(orderId, headers)
  const uid = useId()
  const [files, setFiles] = useState<File[]>([])
  const [utr, setUtr] = useState('')
  const [amount, setAmount] = useState<string | null>(null)
  const [paidOn, setPaidOn] = useState(today)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const waitingOnRazorpay = view?.via === 'razorpay' && view.order.paymentStatus === 'pending'
  useEffect(() => {
    if (!waitingOnRazorpay) return
    const timer = setInterval(() => void reload(), 20_000)
    return () => clearInterval(timer)
  }, [waitingOnRazorpay, reload])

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

  const { order, bank, proof, limits } = view
  const total = f.money(order.total)
  const plain = typedAmount(order.total, currency, locale)

  if (order.paymentStatus === 'paid' || proof?.status === 'approved') {
    return (
      <Panel icon={<CheckCircle2 className="h-6 w-6 text-green-600 dark:text-green-400" aria-hidden />} title={t('bankTransfer.paidTitle')}>
        <p className="text-sm text-foreground-secondary">{t('bankTransfer.paidBody', { number: order.number })}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  if (view.via === 'razorpay' && order.status !== 'cancelled') {
    return (
      <Panel icon={<Clock className="h-6 w-6 text-amber-500" aria-hidden />} title={t('bankTransfer.razorpayTitle')}>
        <p className="text-sm text-foreground-secondary">{t('bankTransfer.razorpayBody', { amount: total, number: order.number })}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  if (proof?.status === 'pending') {
    return (
      <Panel icon={<Clock className="h-6 w-6 text-amber-500" aria-hidden />} title={t('bankTransfer.pendingTitle')}>
        <p className="text-sm text-foreground-secondary">{t('bankTransfer.pendingBody', { number: order.number })}</p>
        <p className="break-all text-sm text-foreground" title={proof.utr}>{t('bankTransfer.submitted', { utr: proof.utr, amount: f.money(proof.amount), date: f.date(proof.paidOn) })}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  if (!view.canSubmit) {
    return (
      <Panel icon={<XCircle className="h-6 w-6 text-foreground-muted" aria-hidden />} title={t('bankTransfer.closedTitle')}>
        <p className="text-sm text-foreground-secondary">{t('bankTransfer.closedBody')}</p>
        {viewOrder(true)}
      </Panel>
    )
  }

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      setTimeout(() => setCopied(null), 1500)
    } catch {}
  }

  const row = (key: string, name: string, value: string, raw = value) =>
    value ? (
      <div key={key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
        <dt className="shrink-0 text-sm text-foreground-muted">{name}</dt>
        <dd className="flex min-w-0 max-w-full items-center gap-2">
          <span className="min-w-0 break-all text-end text-sm font-semibold text-foreground">{value}</span>
          <button
            type="button"
            onClick={() => copy(key, raw)}
            aria-label={copied === key ? t('bankTransfer.copied') : t('bankTransfer.copy', { label: name })}
            className="ui-btn relative hit-44 inline-flex h-control w-control shrink-0 items-center justify-center rounded-md border border-border-default text-foreground-secondary hover:bg-surface-secondary"
          >
            {copied === key ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </dd>
      </div>
    ) : null

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return
    const next = [...files, ...Array.from(list)]
    if (next.reduce((n, file) => n + file.size, 0) > limits.bytes) return setFormError(t('bankTransfer.errors.fileSize'))
    if (next.length > limits.files) return setFormError(t('bankTransfer.errors.files'))
    setFormError(null)
    setFiles(next)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!files.length) return setFormError(t('bankTransfer.errors.files'))
    if (!/^[A-Za-z0-9]{8,35}$/.test(utr)) return setFormError(t('bankTransfer.errors.utr'))
    const paid = amount === null ? order.total : readTypedAmount(amount, currency, locale)
    if (!paid) return setFormError(t('bankTransfer.errors.amount'))
    if (!paidOn || paidOn > today()) return setFormError(t('bankTransfer.errors.date'))
    setBusy(true)
    setFormError(null)
    try {
      const body = new FormData()
      for (const file of files) body.append('files', file)
      body.append('utr', utr.trim())
      body.append('amount', paid.toFixed(2))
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

  return (
    <div className={frame}>
      <div className="flex items-center gap-2 border-b border-border-default px-4 py-3 sm:px-6">
        <Landmark className="h-5 w-5 shrink-0 text-foreground-muted" aria-hidden />
        <h1 className="ui-heading text-sm font-semibold text-foreground">{t('bankTransfer.title')}</h1>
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
          <p className="text-xs text-foreground-muted">{t('bankTransfer.amountLabel')}</p>
          <p className="text-3xl font-bold tabular-nums text-foreground">{total}</p>
        </div>

        {bank ? (
          <div>
            <dl className="divide-y divide-border-default rounded-lg border border-border-default px-3">
              {row('holder', t('bankTransfer.holder'), bank.holder)}
              {row('account', t('bankTransfer.accountNumber'), bank.accountNumber)}
              {row('ifsc', 'IFSC', bank.ifsc)}
              {row('bank', t('bankTransfer.bankName'), bank.bankName)}
              {row('branch', t('bankTransfer.branch'), bank.branch)}
              {row('amount', t('bankTransfer.amountLabel'), total, plain)}
              {row('remark', t('bankTransfer.remarkLabel'), order.number)}
            </dl>
            <p className="mt-2 text-sm text-foreground-secondary">{t('bankTransfer.remark', { number: order.number })}</p>
            {bank.instructions && <p dir="auto" className="mt-2 whitespace-pre-line break-words text-sm text-foreground-secondary">{bank.instructions}</p>}
          </div>
        ) : (
          <p className="text-sm text-red-600 dark:text-red-400">{t('bankTransfer.unavailable')}</p>
        )}

        <form onSubmit={submit} className="space-y-3" noValidate>
          <div>
            <h2 className="ui-heading text-sm font-semibold text-foreground">{t('bankTransfer.proofTitle')}</h2>
            <p className="text-xs text-foreground-muted">{t('bankTransfer.filesHint', { max: limits.files, size: Math.round(limits.bytes / (1024 * 1024)) })}</p>
          </div>

          <div>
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

          <div>
            <label htmlFor={`${uid}-utr`} className={label}>
              {t('bankTransfer.utrLabel')}
            </label>
            <input id={`${uid}-utr`} value={utr} onChange={e => setUtr(e.target.value.replace(/\s+/g, ''))} maxLength={35} autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-describedby={`${uid}-utr-hint`} className={`ui-input ${field} font-mono`} />
            <p id={`${uid}-utr-hint`} className="mt-1 text-xs text-foreground-muted">{t('bankTransfer.utrHint')}</p>
          </div>
          {/* Side by side while the date's words fit ("26 de dez. de 2026"), else one below the other. */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[8rem] flex-1">
              <label htmlFor={`${uid}-amount`} className={label}>
                {t('bankTransfer.amountField')}
              </label>
              <input id={`${uid}-amount`} value={amount ?? plain} onChange={e => setAmount(e.target.value)} inputMode="decimal" autoComplete="off" className={`ui-input ${field} tabular-nums`} />
            </div>
            <div className="min-w-fit flex-1">
              <label htmlFor={`${uid}-date`} className={label}>
                {t('bankTransfer.dateLabel')}
              </label>
              <DatePicker id={`${uid}-date`} className="w-full" triggerClassName={`ui-input ${field} max-md:text-[16px]`} value={paidOn} max={today()} onChange={setPaidOn} />
            </div>
          </div>

          {formError && (
            <p role="alert" className="ui-card rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300">
              {formError}
            </p>
          )}

          <button type="submit" disabled={busy} className={btnPrimary}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {busy ? t('bankTransfer.submitting') : t('bankTransfer.submit')}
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

/** The screen's shape before the order arrives; also the pages' loading.tsx. */
export function BankTransferLoading() {
  const t = useTranslations('checkout')
  const bar = 'animate-pulse rounded bg-surface-secondary'
  return (
    <div className={frame} role="status" aria-busy="true" aria-label={t('bankTransfer.loading')}>
      <div className="border-b border-border-default px-4 py-3 sm:px-6">
        <div className={`${bar} h-5 w-40`} />
      </div>
      <div className="space-y-5 p-4 sm:p-6">
        <div className={`${bar} mx-auto h-9 w-36`} />
        <div className={`${bar} h-56 w-full rounded-lg`} />
        <div className={`${bar} h-11 max-md:h-control w-full rounded-lg`} />
        <div className={`${bar} h-11 max-md:h-control w-full rounded-lg`} />
        <div className={`${bar} h-11 max-md:h-control w-full rounded-lg`} />
      </div>
    </div>
  )
}
