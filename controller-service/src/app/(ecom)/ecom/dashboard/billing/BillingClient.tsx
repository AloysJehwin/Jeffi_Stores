'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import type { TenantRow } from '@/lib/tenant-registry'
import { paymentRequired } from '@/lib/billing/payment-required'
import type { BillingOverview, OverviewLine } from '@controller/lib/billing/overview'
import { focusRing } from '../../_ui'

interface Plan {
  slug: string
  name: string
  tier: number
  monthly_price_inr: string
}

const GREY = 'bg-surface-secondary text-foreground-muted'
const PEACH = 'org-peach org-brown'
const SAGE = 'org-sage org-sage-text'
const RED = 'bg-[#f2d4cd] text-[#8a2e1f]'

type T = ReturnType<typeof useTranslations>

// i18n-keys: controller.ecom.billing.subStatus.*
const SUB_STATUS: Record<string, { label: string; color: string }> = {
  created: { label: 'billing.subStatus.created', color: PEACH },
  authenticated: { label: 'billing.subStatus.authenticated', color: SAGE },
  active: { label: 'billing.subStatus.active', color: SAGE },
  pending: { label: 'billing.subStatus.pending', color: PEACH },
  halted: { label: 'billing.subStatus.halted', color: RED },
  cancelled: { label: 'billing.subStatus.cancelled', color: GREY },
  completed: { label: 'billing.subStatus.completed', color: GREY },
  expired: { label: 'billing.subStatus.expired', color: GREY },
}

// i18n-keys: controller.ecom.billing.lineStatus.*
const LINE_STATUS: Record<OverviewLine['status'], { label: string; color: string }> = {
  trial: { label: 'billing.lineStatus.trial', color: PEACH },
  awaiting_payment: { label: 'billing.lineStatus.awaitingPayment', color: PEACH },
  active: { label: 'billing.lineStatus.active', color: SAGE },
  ending: { label: 'billing.lineStatus.ending', color: GREY },
  legacy_wallet: { label: 'billing.lineStatus.legacyWallet', color: GREY },
  ended: { label: 'billing.lineStatus.ended', color: GREY },
}

// i18n-keys: controller.ecom.billing.method.*
const METHOD: Record<string, string> = { upi: 'billing.method.upi', card: 'billing.method.card', emandate: 'billing.method.emandate', nach: 'billing.method.emandate' }
const ENDED = ['cancelled', 'completed', 'expired']

const fmtDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
const perKey = (interval: string) => (interval === 'yearly' ? 'billing.priceYr' : 'billing.priceMo')

function lineNote(t: T, locale: string, l: OverviewLine): string | null {
  if (l.status === 'trial' && l.trialEndsAt) return t('billing.note.freeUntil', { date: fmtDate(l.trialEndsAt, locale) })
  if (l.status === 'awaiting_payment') return t('billing.note.startsOnApproval')
  if (l.status === 'ending' && l.endsAt) return t('billing.note.endsOn', { date: fmtDate(l.endsAt, locale) })
  if (l.status === 'legacy_wallet') return l.graceUntil ? t('billing.note.moveBy', { date: fmtDate(l.graceUntil, locale) }) : t('billing.note.move')
  if (l.nextAmountPaise != null && l.changesAt && Date.parse(l.changesAt) > Date.now()) return t('billing.note.priceFrom', { amount: rupees(l.nextAmountPaise), date: fmtDate(l.changesAt, locale) })
  if (l.kind === 'showcase_site' && l.amountPaise === 0) return t('billing.note.includedInStore')
  return null
}

const pill = 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium'
const btn = 'inline-block px-4 py-2 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const notice = 'mt-4 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm'

export default function BillingClient({
  tenant,
  plans,
  overview: initialOverview,
  isStore,
  priceInrMonth = null,
  children,
}: {
  tenant: TenantRow
  plans: Plan[]
  /** null when the subscription couldn't be read. */
  overview: BillingOverview | null
  isStore: boolean
  /** tenant_compute.price_inr_month: plan fee + servers + GST on servers. */
  priceInrMonth?: number | null
  /** Add-on cards, shown between the subscription and the cancel section. */
  children?: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const router = useRouter()
  const { showToast } = useToast()
  const [overview, setOverview] = useState(initialOverview)
  const [busy, setBusy] = useState<null | 'pay' | 'cancel'>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const api = `/api/ecom/billing/subscription?tenant=${encodeURIComponent(tenant.slug)}`

  async function postSubscription(action: 'pay_now' | 'cancel') {
    const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) })
    return { ok: res.ok, data: await res.json().catch(() => ({})) }
  }

  async function payNow() {
    setBusy('pay')
    try {
      const { ok, data } = await postSubscription('pay_now')
      if (!ok) {
        showToast(data.error || t('billing.toast.payFailed'), 'error')
        return
      }
      if (data.checkoutUrl) {
        showToast(t('billing.toast.openingPay'), 'info')
        window.location.href = data.checkoutUrl
        return
      }
      setOverview(data)
    } catch {
      showToast(t('billing.toast.network'), 'error')
    } finally {
      setBusy(null)
    }
  }

  // A Showcase-only workspace: everything ends at cycle end.
  async function cancelAll() {
    setBusy('cancel')
    try {
      const { ok, data } = await postSubscription('cancel')
      if (!ok) {
        showToast(data.error || t('billing.toast.cancelFailed'), 'error')
        return
      }
      setOverview(data)
      setConfirmCancel(false)
      showToast(t('billing.toast.sitesCancelled'), 'success')
      router.refresh()
    } catch {
      showToast(t('billing.toast.network'), 'error')
    } finally {
      setBusy(null)
    }
  }

  // A store closes through provisioning: its lines end at cycle end, then the store is closed.
  async function closeStore() {
    setBusy('cancel')
    try {
      const res = await fetch('/api/ecom/provisioning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'deprovision', tenantId: tenant.id }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('billing.toast.failedToCancel'), 'error')
        return
      }
      setConfirmCancel(false)
      // Showcase sites stay on the subscription: the owner approves its lower amount.
      if (data.checkoutUrl) {
        showToast(t('billing.toast.approveLower'), 'info')
        window.location.href = data.checkoutUrl
        return
      }
      showToast(t('billing.toast.storeCancelled'), 'success')
      router.refresh()
    } catch {
      showToast(t('billing.toast.network'), 'error')
    } finally {
      setBusy(null)
    }
  }

  const current = overview?.current ?? null
  const pending = overview?.pending ?? null
  const lines = overview?.lines ?? []
  const storeLine = lines.find(l => l.kind === 'store_plan')
  const yearly = current ? current.interval === 'yearly' : tenant.billing_interval === 'yearly'
  // A workspace with no store and no store application has no store subscription to wait for.
  const mandatory = paymentRequired(tenant) && (isStore || !!tenant.store_request)
  const plan = plans.find(p => p.slug === tenant.plan)
  const fee = Number(plan?.monthly_price_inr ?? 0)

  const subStatus = (s: string) => (SUB_STATUS[s] ? { label: t(SUB_STATUS[s].label), color: SUB_STATUS[s].color } : { label: s, color: GREY })
  const fallbackStatus = tenant.razorpay_subscription_id ? subStatus(tenant.subscription_status) : null
  const status = current ? subStatus(current.status) : fallbackStatus
  const idleLabel = lines.some(l => l.status === 'trial') ? t('billing.lineStatus.trial') : mandatory ? t('billing.idle.awaitingPayment') : t('billing.idle.notBilled')
  const planName = (slug: string) => plans.find(p => p.slug === slug)?.name ?? slug
  const interval = tenant.pending_billing_interval
  const intervalWord = interval === 'yearly' ? t('billing.intervalWord.yearly') : interval === 'monthly' ? t('billing.intervalWord.monthly') : interval
  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>
  const pendingKey = pending?.startAt
    ? pending.upfrontPaise > 0
      ? 'billing.notice.changeFromUpfront'
      : 'billing.notice.changeFrom'
    : pending && pending.upfrontPaise > 0
      ? 'billing.notice.changeUpfront'
      : 'billing.notice.change'
  const nextCharge = current && ['created', 'authenticated', 'active', 'pending'].includes(current.status) ? current.currentEnd ?? current.startAt : null

  const canCloseStore = isStore && !!tenant.razorpay_subscription_id && !ENDED.includes(tenant.subscription_status) && storeLine?.status !== 'ending'
  const canCancelAll = !isStore && !!current && !ENDED.includes(current.status) && lines.some(l => ['active', 'trial', 'awaiting_payment'].includes(l.status))

  return (
    <div className="space-y-8">
      <div className="rounded-2xl border border-border-default bg-surface-elevated p-6">
        <h2 className="text-sm font-semibold text-foreground-muted uppercase tracking-widest mb-4">{t('billing.current.title')}</h2>
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-2xl font-bold text-foreground">{isStore ? plan?.name ?? tenant.plan ?? '—' : 'Showcase'}</div>
            <div className="text-sm text-foreground-muted mt-0.5">{yearly ? t('billing.current.yearly') : t('billing.current.monthly')}</div>
          </div>
          <span className={`${pill} ${status?.color ?? GREY}`}>{status?.label ?? idleLabel}</span>
          {tenant.pending_plan && (
            <div className="w-full text-sm text-foreground-muted">
              {/* i18n-keys: controller.ecom.billing.current.* */}
              {t.rich(interval ? 'billing.current.movesToInterval' : 'billing.current.movesTo', {
                plan: planName(tenant.pending_plan),
                interval: intervalWord ?? '',
                b: chunks => <span className="text-foreground font-medium">{chunks}</span>,
              })}
            </div>
          )}
        </div>

        {(nextCharge || current?.paymentMethod) && (
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            {nextCharge && current && (
              <div>
                <dt className="text-foreground-muted">{t('billing.current.nextCharge')}</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {t('billing.current.amountOn', { amount: rupees(current.amountPaise), date: fmtDate(nextCharge, locale) })}
                </dd>
              </div>
            )}
            {current?.paymentMethod && (
              <div>
                <dt className="text-foreground-muted">{t('billing.current.paymentMethod')}</dt>
                <dd className="font-medium text-foreground">{METHOD[current.paymentMethod] ? t(METHOD[current.paymentMethod]) : current.paymentMethod}</dd>
              </div>
            )}
          </dl>
        )}

        {current?.status === 'created' && current.checkoutUrl && (
          <div className={`${notice} org-peach`}>
            <p className="min-w-0 flex-1">{t('billing.notice.approveToStart')}</p>
            <a href={current.checkoutUrl} className={`${btn} bg-accent-600 hover:bg-accent-700 text-white ${focusRing}`}>
              {t('billing.approvePayment')}
            </a>
          </div>
        )}
        {current?.status === 'pending' && (
          <div className={`${notice} org-peach`}>
            <p className="min-w-0 flex-1">{t.rich('billing.notice.paymentDue', { strong })}</p>
            {current.checkoutUrl && (
              <a href={current.checkoutUrl} className={`${btn} border border-border-default text-foreground hover:bg-surface-secondary ${focusRing}`}>
                {t('billing.updateMethod')}
              </a>
            )}
          </div>
        )}
        {current?.status === 'halted' && (
          <div className={`${notice} bg-[#f6d5cc]/60 text-[#8a2e1f]`}>
            <p className="min-w-0 flex-1">
              {current.graceUntil
                ? t.rich('billing.notice.haltedGrace', { date: fmtDate(current.graceUntil, locale), strong })
                : t.rich('billing.notice.halted', { strong })}
            </p>
            <button onClick={payNow} disabled={busy !== null} className={`${btn} bg-[#8a2e1f] hover:bg-[#6f2418] text-white`}>
              {busy === 'pay' ? t('billing.opening') : t('billing.payNow')}
            </button>
          </div>
        )}
        {pending?.checkoutUrl && (
          <div className={`${notice} org-peach`}>
            <p className="min-w-0 flex-1">
              {/* i18n-keys: controller.ecom.billing.notice.* */}
              {t.rich(pendingKey, {
                total: t(perKey(pending.interval), { amount: rupees(pending.amountPaise) }),
                date: pending.startAt ? fmtDate(pending.startAt, locale) : '',
                upfront: rupees(pending.upfrontPaise),
                strong,
              })}
            </p>
            <a href={pending.checkoutUrl} className={`${btn} bg-accent-600 hover:bg-accent-700 text-white ${focusRing}`}>
              {t('billing.approve')}
            </a>
          </div>
        )}
        {overview && overview.legacy > 0 && (
          <div className={`${notice} org-peach`}>
            <p className="min-w-0 flex-1">{t('billing.notice.legacy', { count: overview.legacy })}</p>
            <Link href={`/dashboard/billing/subscribe?tenant=${encodeURIComponent(tenant.slug)}`} className={`${btn} bg-accent-600 hover:bg-accent-700 text-white ${focusRing}`}>
              {t('billing.setUp')}
            </Link>
          </div>
        )}

        {lines.length > 0 && overview && (
          <div className="mt-6">
            <ul className="divide-y divide-border-default border-y border-border-default">
              {lines.map(l => {
                const st = LINE_STATUS[l.status]
                const note = lineNote(t, locale, l)
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-foreground break-words">{l.label}</div>
                      {note && <div className="text-xs text-foreground-muted mt-0.5">{note}</div>}
                    </div>
                    <span className={`${pill} ${st.color}`}>{t(st.label)}</span>
                    <div className="min-w-[5.5rem] text-right text-sm font-semibold tabular-nums text-foreground">{t('billing.priceMo', { amount: rupees(l.amountPaise) })}</div>
                  </li>
                )
              })}
            </ul>
            <div className="flex flex-wrap items-baseline justify-between gap-2 pt-3 text-sm">
              <span className="text-foreground-muted">{t('billing.monthlyTotal')}</span>
              <span className="font-semibold text-foreground tabular-nums">
                {t('billing.priceMo', { amount: rupees(overview.monthlyPaise) })}
                {yearly && <span className="font-normal text-foreground-muted"> · {t('billing.billedYear', { amount: rupees(overview.cyclePaise) })}</span>}
              </span>
            </div>
          </div>
        )}

        {isStore && !storeLine && priceInrMonth != null && priceInrMonth > 0 && (
          <div className="mt-4 text-sm text-foreground-secondary">
            {t.rich('billing.breakdown', {
              plan: inr(fee),
              servers: inr(Math.max(0, priceInrMonth - fee)),
              total: t('billing.priceMo', { amount: inr(priceInrMonth) }),
              b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
            })}
            {yearly && <> · {t('billing.billedYear', { amount: inr(priceInrMonth * 10) })}</>}
            {!current && !mandatory && <span className="text-foreground-muted"> {t('billing.startsLater')}</span>}
          </div>
        )}
        {isStore && (
          <p className="mt-4 text-sm text-foreground-secondary">
            {t.rich('billing.changePlan', { link: chunks => <a href="/dashboard/compute" className={`underline ${focusRing}`}>{chunks}</a> })}
          </p>
        )}
      </div>

      {children}

      {(canCloseStore || canCancelAll) && (
        <div className="rounded-2xl border border-[#e0a89c] bg-surface-elevated p-6">
          <h2 className="text-sm font-semibold text-[#8a2e1f] uppercase tracking-widest mb-2">{t('billing.cancel.title')}</h2>
          <p className="text-sm text-foreground-muted mb-4">
            {canCloseStore ? t('billing.cancel.storeText') : t('billing.cancel.sitesText')}
          </p>
          {!confirmCancel ? (
            <button
              onClick={() => setConfirmCancel(true)}
              className="px-5 py-2.5 rounded-xl border border-[#e0a89c] text-[#8a2e1f] hover:bg-[#f2d4cd] text-sm font-semibold transition-colors"
            >
              {t('billing.cancel.title')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-foreground">
                {canCloseStore ? t('billing.cancel.confirmStore') : t('billing.cancel.confirmSites')}
              </span>
              <button
                onClick={canCloseStore ? closeStore : cancelAll}
                disabled={busy !== null}
                className="px-4 py-2 rounded-xl bg-[#8a2e1f] hover:bg-[#6f2418] disabled:opacity-40 text-white text-sm font-semibold transition-colors"
              >
                {busy === 'cancel' ? t('billing.cancel.cancelling') : t('billing.cancel.yes')}
              </button>
              <button
                onClick={() => setConfirmCancel(false)}
                disabled={busy !== null}
                className="px-4 py-2 rounded-xl border border-border-default text-foreground-muted hover:bg-surface-secondary text-sm font-medium transition-colors"
              >
                {t('billing.cancel.keep')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
