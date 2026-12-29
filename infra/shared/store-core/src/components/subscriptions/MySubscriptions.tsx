'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { bp } from '@/lib/shared/business-path'
import AccountMobileHeader from '@/components/visitor/AccountMobileHeader'
import BusinessAccountMobileHeader from '@/components/business/AccountMobileHeader'
import { SubscriptionCardSkeleton } from '@/components/visitor/skeletons/account'
import Ltr from '@/components/ui/Ltr'
import { useUnitWord } from '@/components/shared/UnitLabel'

export interface SubscriptionItem {
  id: string
  status: string
  statusLabel: string
  productId: string
  productName: string
  productSlug: string
  imageUrl: string | null
  isDigital: boolean
  interval: string
  intervalLabel: string
  quantity: number
  /** The pack the quantity counts; none for single pieces. */
  unit?: string | null
  amount: number
  currentCycle?: number
  totalCycles?: number | null
  minCycles?: number | null
  currentEnd: string | null
  nextChargeAt: string | null
  cancelAtCycleEnd: boolean
  accessExpiresAt: string | null
  billingProvider?: 'razorpay' | 'phonepe'
  address: { name: string; line1: string; city: string; state: string; pincode: string } | null
  orders: Array<{ id: string; orderNumber: string; status: string; total: number; createdAt: string; cycle: number }>
}

type Action = 'cancel' | 'pause' | 'resume' | 'address'

const STATUS_TONE: Record<string, string> = {
  active: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  authenticated: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  created: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
  pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  paused: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  halted: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
}
const ENDED = new Set(['cancelled', 'completed', 'expired'])

export function MySubscriptions({ isBusiness }: { isBusiness: boolean }) {
  const t = useTranslations('account')
  const tCommon = useTranslations('common')
  const fmt = useStoreFormatters()
  const unitWord = useUnitWord()
  const { user, isLoading, unsure } = useAuth()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const router = useLocaleRouter()
  const fmtDate = (d: string | null) =>
    d ? fmt.date(d, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
  // The server sends English labels too; they show for a value with no words of its own.
  // i18n-keys: account.subscriptions.status.*
  const statusText = (s: SubscriptionItem) =>
    t.has(`subscriptions.status.${s.status}`) ? t(`subscriptions.status.${s.status}`) : s.statusLabel
  // i18n-keys: account.subscriptions.interval.*
  const intervalText = (s: SubscriptionItem) =>
    t.has(`subscriptions.interval.${s.interval}`) ? t(`subscriptions.interval.${s.interval}`) : s.intervalLabel
  const portalHeader: Record<string, string> = isBusiness ? { 'X-Auth-Portal': 'business' } : {}
  const p = (path: string) => (isBusiness ? bp(`/business${path}`) : path)

  const [subs, setSubs] = useState<SubscriptionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [addressFor, setAddressFor] = useState<string | null>(null)
  const [addresses, setAddresses] = useState<Array<{ id: string; full_name: string; city: string; postal_code: string }>>(
    []
  )

  useEffect(() => {
    if (!isLoading && !user) {
      const redirect = '/account/subscriptions'
      router.push(isBusiness ? bp(`/business/signin?redirect=${redirect}`) : `/login?redirect=${redirect}`)
      return
    }
    if (!user) return
    fetch('/api/user/subscriptions', { credentials: 'include', headers: { ...portalHeader } })
      .then(r => (r.ok ? r.json() : { subscriptions: [] }))
      .then(d => setSubs(d.subscriptions ?? []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [user, isLoading])

  const run = async (id: string, action: Action, addressId?: string) => {
    setBusy(id)
    try {
      const r = await fetch(`/api/user/subscriptions/${id}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        body: JSON.stringify(addressId ? { action, addressId } : { action }),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || t('subscriptions.updateFailed'))
      setSubs(prev => prev.map(s => (s.id === id ? data.subscription : s)))
      setAddressFor(null)
      showToast(t('subscriptions.updated'), 'success')
    } catch (e: any) {
      showToast(e?.message || t('subscriptions.updateFailed'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const ask = async (s: SubscriptionItem, action: Exclude<Action, 'address'>) => {
    const date = fmtDate(s.currentEnd)
    const copy = {
      cancel: {
        title: t('subscriptions.cancel.title'),
        message: s.isDigital ? t('subscriptions.cancel.access', { date }) : t('subscriptions.cancel.deliveries', { date }),
        confirmLabel: t('subscriptions.cancel.confirm'),
        variant: 'danger' as const,
      },
      pause: {
        title: t('subscriptions.pause.title'),
        message: t('subscriptions.pause.message'),
        confirmLabel: t('subscriptions.pause.confirm'),
      },
      resume: {
        title: t('subscriptions.resume.title'),
        message: t('subscriptions.resume.message'),
        confirmLabel: t('subscriptions.resume.confirm'),
      },
    }[action]
    if (await confirm(copy)) run(s.id, action)
  }

  const openAddress = async (id: string) => {
    setAddressFor(id)
    if (addresses.length) return
    const r = await fetch('/api/user/addresses', { credentials: 'include', headers: { ...portalHeader } }).catch(
      () => null
    )
    if (r?.ok) setAddresses((await r.json()).addresses ?? [])
  }

  const changeAddress = async (id: string, addressId: string) => {
    const ok = await confirm({
      title: t('subscriptions.changeAddress.title'),
      message: t('subscriptions.changeAddress.message'),
      confirmLabel: t('subscriptions.changeAddress.confirm'),
    })
    if (ok) run(id, 'address', addressId)
  }

  // Unsure who it is: the list keeps its skeletons.
  if (!user && !unsure) return null

  const btn =
    'ui-btn inline-flex min-h-11 max-md:min-h-control items-center justify-center px-3 py-1.5 rounded-lg text-sm font-medium border border-border-secondary hover:bg-surface-secondary disabled:opacity-50 lg:min-h-0'

  return (
    <div className="bg-surface min-h-screen">
      {isBusiness ? <BusinessAccountMobileHeader /> : <AccountMobileHeader />}
      <div className="container mx-auto px-4 pt-4 pb-8 space-y-4">
        {loading ? (
          <>
            <SubscriptionCardSkeleton />
            <SubscriptionCardSkeleton />
          </>
        ) : subs.length === 0 ? (
          <div className="ui-card bg-surface-elevated rounded-lg border border-border-default p-8 max-md:px-4 text-center">
            <p className="text-foreground-secondary mb-3">{t('subscriptions.empty')}</p>
            <LocaleLink href={isBusiness ? bp('/business') : '/'} className="inline-flex min-h-11 items-center text-accent-600 font-medium">
              {t('subscriptions.browse')}
            </LocaleLink>
          </div>
        ) : (
          subs.map(s => {
            const ended = ENDED.has(s.status)
            const canCancel = !ended && !s.cancelAtCycleEnd && s.status !== 'created'
            const canPause = s.status === 'active' && !s.cancelAtCycleEnd
            // PhonePe Autopay: a failed renewal is retried by resuming.
            const retry = s.status === 'halted' && s.billingProvider === 'phonepe'
            const canResume = s.status === 'paused' || retry
            const canAddress = !s.isDigital && !ended
            const paid = s.currentCycle ?? 0
            const locked = !!s.minCycles && paid < s.minCycles
            return (
              <article
                key={s.id}
                data-testid={`subscription-${s.id}`}
                className="ui-card bg-surface-elevated rounded-lg border border-border-default p-4 space-y-3"
              >
                <div className="flex gap-3 items-start">
                  {s.imageUrl && <img src={s.imageUrl} alt="" className="w-16 h-16 shrink-0 rounded object-cover" />}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <LocaleLink href={p(`/products/${s.productSlug}`)} className="min-w-0 max-w-full font-semibold text-foreground truncate">
                        {s.productName}
                      </LocaleLink>
                      <span
                        className={`ui-badge px-2 py-0.5 rounded-full text-xs font-semibold ${
                          STATUS_TONE[s.status] ?? 'bg-surface-secondary text-foreground-secondary'
                        }`}
                      >
                        {statusText(s)}
                      </span>
                      {s.cancelAtCycleEnd && !ended && (
                        <span className="text-xs text-foreground-muted">{t('subscriptions.ends', { date: fmtDate(s.currentEnd) })}</span>
                      )}
                    </div>
                    <p className="text-sm text-foreground-secondary">
                      {fmt.money(Number(s.amount))} · {intervalText(s)}
                      {!s.isDigital && ` · ${t('subscriptions.qty', { quantity: s.unit ? `${s.quantity} ${unitWord(s.unit)}` : s.quantity })}`}
                      {s.totalCycles ? ` · ${t('subscriptions.cycleOf', { paid, total: s.totalCycles })}` : ''}
                    </p>
                    {!ended && !s.cancelAtCycleEnd && s.nextChargeAt && (
                      <p className="text-sm text-foreground-secondary">
                        {t('subscriptions.nextCharge', { date: fmtDate(s.nextChargeAt) })}
                      </p>
                    )}
                    {s.isDigital && s.accessExpiresAt && (
                      <p className="text-sm text-foreground-secondary">
                        {t('subscriptions.accessUntil', { date: fmtDate(s.accessExpiresAt) })}
                      </p>
                    )}
                    {s.address && (
                      <p className="break-words text-xs text-foreground-muted">
                        {s.address.name}, {s.address.line1}, {s.address.city}, {s.address.state} <Ltr>{s.address.pincode}</Ltr>
                      </p>
                    )}
                  </div>
                </div>

                {!ended && (
                  <div className="flex flex-wrap gap-2">
                    {canPause && (
                      <button className={btn} disabled={busy === s.id || locked} onClick={() => ask(s, 'pause')}>
                        {t('subscriptions.pause.confirm')}
                      </button>
                    )}
                    {canResume && (
                      <button className={btn} disabled={busy === s.id} onClick={() => ask(s, 'resume')}>
                        {retry ? t('subscriptions.retry') : t('subscriptions.resume.confirm')}
                      </button>
                    )}
                    {canAddress && (
                      <button className={btn} disabled={busy === s.id} onClick={() => openAddress(s.id)}>
                        {t('subscriptions.changeAddress.confirm')}
                      </button>
                    )}
                    {canCancel && (
                      <button
                        className={`${btn} text-red-600 dark:text-red-400`}
                        disabled={busy === s.id || locked}
                        onClick={() => ask(s, 'cancel')}
                      >
                        {tCommon('actions.cancel')}
                      </button>
                    )}
                    {locked && (canPause || canCancel) && (
                      <p className="basis-full text-xs text-foreground-muted" data-testid="subscription-commitment">
                        {t('subscriptions.commitment', { min: Number(s.minCycles), paid })}
                      </p>
                    )}
                  </div>
                )}

                {addressFor === s.id && (
                  <div className="border border-border-default rounded-lg p-3 space-y-2">
                    <p className="text-sm font-medium text-foreground">{t('subscriptions.deliverTo')}</p>
                    {addresses.length === 0 ? (
                      <p className="text-sm text-foreground-muted">
                        {t('subscriptions.noAddresses')}{' '}
                        <LocaleLink href={p('/account/addresses')} className="text-accent-600">
                          {t('subscriptions.addOne')}
                        </LocaleLink>
                      </p>
                    ) : (
                      addresses.map(a => (
                        <button
                          key={a.id}
                          type="button"
                          disabled={busy === s.id}
                          onClick={() => changeAddress(s.id, a.id)}
                          className="ui-btn block min-h-11 max-md:min-h-control w-full break-words text-start text-sm px-3 py-2 rounded hover:bg-surface-secondary"
                        >
                          {a.full_name} — {a.city} <Ltr>{a.postal_code}</Ltr>
                        </button>
                      ))
                    )}
                    <button type="button" className="inline-flex min-h-11 items-center text-sm text-foreground-muted" onClick={() => setAddressFor(null)}>
                      {tCommon('actions.close')}
                    </button>
                  </div>
                )}

                {s.orders.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer py-3 text-foreground-secondary lg:py-0">
                      {t('subscriptions.cycleOrders', { count: s.orders.length })}
                    </summary>
                    <ul className="mt-2 space-y-1">
                      {s.orders.map(o => (
                        <li key={o.id} className="flex flex-wrap items-center justify-between gap-x-3">
                          <LocaleLink href={p(`/account/orders/${o.id}`)} className="inline-flex min-h-11 items-center text-accent-600 lg:min-h-0">
                            {t('subscriptions.cycleOrder', { cycle: o.cycle, orderNumber: o.orderNumber })}
                          </LocaleLink>
                          <span className="text-foreground-secondary">
                            {fmtDate(o.createdAt)} · {fmt.money(Number(o.total))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            )
          })
        )}
      </div>
    </div>
  )
}

export function MySubscriptionsVisitor() {
  return <MySubscriptions isBusiness={false} />
}

export function MySubscriptionsBusiness() {
  return <MySubscriptions isBusiness={true} />
}
