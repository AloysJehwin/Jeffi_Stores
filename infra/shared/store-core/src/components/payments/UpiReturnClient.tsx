'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { clearPendingUpi, type UpiIntentStatus, type UpiIntentView, type UpiPurpose } from './useUpiPayment'

// The return page's body: polls the intent every 2 s for up to ~3 minutes, then redirects or explains.

const POLL_MS = 2000
const MAX_POLLS = 90

export interface UpiReturnClientProps {
  intentId: string
  /** Where a paid order goes; wins over the intent's `returnTo` when the result names an order. */
  orderHref?: (orderId: string, purpose: UpiPurpose) => string
  /** Where to go when the intent carries no `returnTo` (wallet page, orders list…). */
  fallbackHref: string
  /** "Try again" destination for failed / expired payments; defaults to `fallbackHref`. */
  retryHref?: string
  /** Extra request headers (business portal). */
  headers?: Record<string, string>
  /** Status endpoint base; see useUpiPayment's apiBase. */
  apiBase?: string
  /** Called once when the payment completed, before the redirect (e.g. clear the cart). */
  onCompleted?: (view: UpiIntentView) => void
}

type Phase = 'checking' | 'redirecting' | 'awaiting' | 'failed' | 'timeout' | 'error'

export default function UpiReturnClient({ intentId, orderHref, fallbackHref, retryHref, headers, apiBase = '/api/payments/upi', onCompleted }: UpiReturnClientProps) {
  const t = useTranslations('checkout')
  const localize = useLocalizedHref()
  const [phase, setPhase] = useState<Phase>('checking')
  const [status, setStatus] = useState<UpiIntentStatus | null>(null)
  const [view, setView] = useState<UpiIntentView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const done = useRef(false)

  const target = (v: UpiIntentView | null) => {
    const oid = v?.result?.orderId
    if (oid && orderHref) return orderHref(oid, v!.purpose)
    return v?.returnTo || fallbackHref
  }

  useEffect(() => {
    if (phase !== 'checking') return
    let active = true
    let polls = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const res = await fetch(`${apiBase}/${encodeURIComponent(intentId)}`, { credentials: 'include', cache: 'no-store', headers })
        const data = (await res.json().catch(() => ({}))) as UpiIntentView & { error?: string }
        if (!active) return
        if (!res.ok) throw new Error(data.error || t('upi.checkFailedStatus', { status: res.status }))
        setView(data)
        setStatus(data.status)
        if (data.status === 'completed') {
          if (!done.current) {
            done.current = true
            clearPendingUpi()
            onCompleted?.(data)
          }
          setPhase('redirecting')
          window.location.replace(localize(target(data)))
          return
        }
        if (data.status === 'awaiting_confirmation') {
          clearPendingUpi()
          setPhase('awaiting')
          return
        }
        if (data.status === 'failed' || data.status === 'expired' || data.status === 'rejected') {
          clearPendingUpi()
          setPhase('failed')
          return
        }
        polls++
        if (polls >= MAX_POLLS) {
          setPhase('timeout')
          return
        }
        timer = setTimeout(poll, POLL_MS)
      } catch (e: any) {
        if (!active) return
        polls++
        if (polls >= MAX_POLLS) {
          setError(e?.message || t('upi.checkFailed'))
          setPhase('error')
          return
        }
        timer = setTimeout(poll, POLL_MS)
      }
    }
    poll()
    return () => {
      active = false
      if (timer) clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intentId, phase, attempt])

  const again = retryHref ?? fallbackHref
  const dest = target(view)
  const orderNo = view?.result?.orderNumber

  if (phase === 'checking' || phase === 'redirecting') {
    return (
      <Panel icon={<Loader2 className="h-6 w-6 animate-spin text-accent-500" aria-hidden />} title={phase === 'redirecting' ? t('upi.received') : t('upi.confirming')}>
        <p className="text-sm text-foreground-secondary">
          {phase === 'redirecting' ? t('upi.takingBack') : t('upi.checkingBankHint')}
        </p>
      </Panel>
    )
  }

  if (phase === 'awaiting') {
    return (
      <Panel icon={<Clock className="h-6 w-6 text-amber-500" aria-hidden />} title={t('upi.notedTitle')}>
        <p className="text-sm text-foreground-secondary">{orderNo ? t('upi.notedBodyOrder', { order: orderNo }) : t('upi.notedBody')}</p>
        <LocaleLink href={dest} className="ui-btn inline-flex h-11 max-md:h-control w-full whitespace-nowrap items-center justify-center rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white hover:bg-accent-600 sm:w-auto">
          {view?.result?.orderId ? t('upi.viewOrder') : t('upi.continue')}
        </LocaleLink>
      </Panel>
    )
  }

  if (phase === 'failed') {
    const reasons: Record<string, { title: string; body: string }> = {
      failed: { title: t('upi.failedTitle'), body: t('upi.failedBody') },
      expired: { title: t('upi.expiredTitle'), body: t('upi.requestTimedOut') },
      rejected: { title: t('upi.rejectedTitle'), body: t('upi.rejectedBody') },
    }
    const f = reasons[status ?? 'failed'] ?? reasons.failed
    return (
      <Panel icon={<XCircle className="h-6 w-6 text-red-500" aria-hidden />} title={f.title}>
        <p className="text-sm text-foreground-secondary">{f.body}</p>
        <LocaleLink href={again} className="ui-btn inline-flex h-11 max-md:h-control w-full whitespace-nowrap items-center justify-center rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white hover:bg-accent-600 sm:w-auto">
          {t('upi.tryAgain')}
        </LocaleLink>
      </Panel>
    )
  }

  return (
    <Panel icon={<CheckCircle2 className="h-6 w-6 text-foreground-muted" aria-hidden />} title={t('upi.stillWaiting')}>
      <p className="text-sm text-foreground-secondary">
        {error ?? t('upi.notConfirmedYet')}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-center">
        <button
          type="button"
          onClick={() => {
            setError(null)
            setAttempt(a => a + 1)
            setPhase('checking')
          }}
          className="ui-btn inline-flex h-11 max-md:h-control items-center justify-center rounded-lg bg-accent-500 px-4 text-sm font-semibold text-white hover:bg-accent-600"
        >
          {t('upi.checkAgain')}
        </button>
        <LocaleLink href={dest} className="ui-btn inline-flex h-11 max-md:h-control whitespace-nowrap items-center justify-center rounded-lg border border-border-default px-4 text-sm font-medium text-foreground hover:bg-surface-secondary">
          {t('upi.continue')}
        </LocaleLink>
      </div>
    </Panel>
  )
}

function Panel({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="ui-card mx-auto w-full max-w-md space-y-4 rounded-xl border border-border-default bg-surface-elevated p-6 text-center sm:p-8" role="status" aria-live="polite">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-secondary">{icon}</div>
      <h1 className="ui-heading text-lg font-semibold text-foreground">{title}</h1>
      {children}
    </div>
  )
}

/** The same frame the pages show before the client mounts. */
export function UpiReturnLoading() {
  const t = useTranslations('checkout')
  return (
    <div className="ui-card mx-auto w-full max-w-md space-y-4 rounded-xl border border-border-default bg-surface-elevated p-6 text-center sm:p-8" role="status" aria-busy="true">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-surface-secondary">
        <Loader2 className="h-6 w-6 animate-spin text-accent-500" aria-hidden />
      </div>
      <h1 className="ui-heading text-lg font-semibold text-foreground">{t('upi.confirming')}</h1>
      <p className="text-sm text-foreground-secondary">{t('upi.checkingBankHint')}</p>
    </div>
  )
}
