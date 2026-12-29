'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { minorDigits } from '@jeffi/pricing'
import { useToast } from '@/contexts/ToastContext'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { TenantRow } from '@/lib/tenant-registry'
import { paymentRequired } from '@/lib/billing/payment-required'
import type { BillingOverview, OverviewLine } from '@controller/lib/billing/overview'
import { focusRing } from '../../_ui'
import MoneyHero, { HeroLabel, HeroStat, HeroStats, Money, heroFigure } from '../wallet/MoneyHero'
import { fmtIn } from '../_components/finance'
import Meter from './Meter'
import { LineCouponNote } from '../../_ui/CouponBill'
import { useIndiaStore } from '@controller/components/ecom/StoreRegion'
import { cardCls } from '../_components/surface'

interface Plan {
  slug: string
  name: string
  tier: number
  monthly_price_inr: string
}

const GREY = 'bg-surface-secondary text-foreground-muted'
const WAIT = 'org-gold-soft org-gold-text'
const SAGE = 'org-sage org-sage-text'
const RED = 'org-rose org-burgundy-text'

type T = ReturnType<typeof useTranslations>

// i18n-keys: controller.ecom.billing.subStatus.*
const SUB_STATUS: Record<string, { label: string; color: string }> = {
  created: { label: 'billing.subStatus.created', color: WAIT },
  authenticated: { label: 'billing.subStatus.authenticated', color: SAGE },
  active: { label: 'billing.subStatus.active', color: SAGE },
  pending: { label: 'billing.subStatus.pending', color: WAIT },
  halted: { label: 'billing.subStatus.halted', color: RED },
  cancelled: { label: 'billing.subStatus.cancelled', color: GREY },
  completed: { label: 'billing.subStatus.completed', color: GREY },
  expired: { label: 'billing.subStatus.expired', color: GREY },
}

// i18n-keys: controller.ecom.billing.lineStatus.*
const LINE_STATUS: Record<OverviewLine['status'], { label: string; color: string }> = {
  trial: { label: 'billing.lineStatus.trial', color: WAIT },
  awaiting_payment: { label: 'billing.lineStatus.awaitingPayment', color: WAIT },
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
// Amounts count the smallest unit of the bill's currency (rupees, or the store's own); rupees read as before.
const rupees = (paise: number, currency = 'INR', locale = 'en') =>
  currency === 'INR' ? `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : fmtIn(paise / 10 ** minorDigits(currency), currency, locale)
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`
const perKey = (interval: string) => (interval === 'yearly' ? 'billing.priceYr' : 'billing.priceMo')

/** Days in the running billing period and how many are left; null once it has passed. */
function billingPeriod(end: string, yearly: boolean) {
  const to = new Date(end)
  const from = new Date(end)
  if (yearly) from.setFullYear(from.getFullYear() - 1)
  else from.setMonth(from.getMonth() - 1)
  const days = Math.round((to.getTime() - from.getTime()) / 86_400_000)
  const left = Math.ceil((to.getTime() - Date.now()) / 86_400_000)
  return left > 0 && left <= days ? { days, left } : null
}

function lineNote(t: T, locale: string, l: OverviewLine): string | null {
  if (l.status === 'trial' && l.trialEndsAt) return t('billing.note.freeUntil', { date: fmtDate(l.trialEndsAt, locale) })
  if (l.status === 'awaiting_payment') return t('billing.note.startsOnApproval')
  if (l.status === 'ending' && l.endsAt) return t('billing.note.endsOn', { date: fmtDate(l.endsAt, locale) })
  if (l.status === 'legacy_wallet') return l.graceUntil ? t('billing.note.moveBy', { date: fmtDate(l.graceUntil, locale) }) : t('billing.note.move')
  if (l.nextAmountPaise != null && l.changesAt && Date.parse(l.changesAt) > Date.now()) return t('billing.note.priceFrom', { amount: rupees(l.nextAmountPaise, l.currency, locale), date: fmtDate(l.changesAt, locale) })
  if (l.kind === 'showcase_site' && l.amountPaise === 0) return t('billing.note.includedInStore')
  return null
}

const pill = 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium'
const btn = 'inline-block max-md:inline-flex max-md:items-center max-md:justify-center max-w-full shrink-0 text-center px-4 py-2 max-md:py-1.5 max-md:min-h-control rounded-xl max-md:rounded-full text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const primary = `${btn} border border-transparent ecom-accent-bg ecom-sheen ${focusRing}`
const notice = 'mt-4 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm'
const box = cardCls
// Wraps the action under the text rather than squeezing the text beside it.
const noticeText = 'min-w-0 flex-1 basis-56'

export default function BillingClient({
  tenant,
  plans,
  overview: initialOverview,
  isStore,
  priceInrMonth = null,
  priceOwn = null,
  storage = null,
  yearlyMonths = 10,
  closingDays = 7,
  children,
  coupons,
}: {
  tenant: TenantRow
  plans: Plan[]
  /** null when the subscription couldn't be read. */
  overview: BillingOverview | null
  isStore: boolean
  /** tenant_compute.price_inr_month: plan fee + servers + GST on servers. */
  priceInrMonth?: number | null
  /** That price in the store's own currency (smallest unit), when its bill charges in it. */
  priceOwn?: { minor: number; currency: string } | null
  /** Files stored against the plan's file-storage size; null when there is no limit to show. */
  storage?: { usedGb: number; capGb: number } | null
  /** Months a yearly subscription bills (lib/billing/lines YEARLY_MULTIPLIER, which is server-only). */
  yearlyMonths?: number
  /** Days an Optional store stays open once its owner closes it (lib/billing/closing CLOSING_DAYS). */
  closingDays?: number
  /** Add-on cards and invoices, shown between the subscription and the cancel section. */
  children?: ReactNode
  /** The coupon field and Showcase coupons waiting for a site. */
  coupons?: ReactNode
}) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const india = useIndiaStore()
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
      showToast(data.status === 'closing_scheduled' ? t('billing.toast.storeClosing', { date: fmtDate(new Date(data.endsAt * 1000).toISOString(), locale) }) : t('billing.toast.storeCancelled'), 'success')
      router.refresh()
    } catch {
      showToast(t('billing.toast.network'), 'error')
    } finally {
      setBusy(null)
    }
  }

  async function keepStore() {
    setBusy('cancel')
    try {
      const res = await fetch('/api/ecom/provisioning', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'keep', tenantId: tenant.id }),
      })
      showToast(res.ok ? t('billing.toast.storeKept') : t('billing.toast.keepFailed'), res.ok ? 'success' : 'error')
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
  const breakdown = (month: number) => ({
    plan: inr(fee),
    servers: inr(Math.max(0, month - fee)),
    total: t('billing.priceMo', { amount: inr(month) }),
    b: (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>,
  })
  const pendingKey = pending?.startAt
    ? pending.upfrontPaise > 0
      ? 'billing.notice.changeFromUpfront'
      : 'billing.notice.changeFrom'
    : pending && pending.upfrontPaise > 0
      ? 'billing.notice.changeUpfront'
      : 'billing.notice.change'
  const nextCharge = current && ['created', 'authenticated', 'active', 'pending'].includes(current.status) ? current.currentEnd ?? current.startAt : null

  const subscribed = !!tenant.razorpay_subscription_id && !ENDED.includes(tenant.subscription_status)
  const canCloseStore = isStore && subscribed && storeLine?.status !== 'ending'
  // An Optional store has no paid cycle to run out: it closes some days after its owner asks.
  const optional = isStore && tenant.kind !== 'flagship' && !paymentRequired(tenant)
  const closesAt = optional ? tenant.closes_at ?? null : null
  const canCloseOptional = optional && !subscribed && !closesAt && ['active', 'suspended'].includes(tenant.status)
  const canCancelAll = !isStore && !!current && !ENDED.includes(current.status) && lines.some(l => ['active', 'trial', 'awaiting_payment'].includes(l.status))
  const closing = canCloseOptional
    ? { title: t('billing.close.title'), text: t('billing.close.text', { days: closingDays }), sure: t('billing.close.confirm'), yes: t('billing.close.yes'), keep: t('billing.close.keep'), run: closeStore }
    : canCloseStore
      ? { title: t('billing.cancel.title'), text: t('billing.cancel.storeText'), sure: t('billing.cancel.confirmStore'), yes: t('billing.cancel.yes'), keep: t('billing.cancel.keep'), run: closeStore }
      : canCancelAll
        ? { title: t('billing.cancel.title'), text: t('billing.cancel.sitesText'), sure: t('billing.cancel.confirmSites'), yes: t('billing.cancel.yes'), keep: t('billing.cancel.keep'), run: cancelAll }
        : null
  const heroPrice = overview && lines.length > 0 && overview.monthlyPaise > 0 ? overview.monthlyPaise / 100 : isStore && !storeLine && priceInrMonth ? priceInrMonth : null
  // The same in the store's own currency, when its bill charges in it.
  const billOwn = overview?.currency && overview.currency !== 'INR' ? overview.currency : null
  const heroOwn =
    heroPrice == null ? null : billOwn && lines.length > 0 && overview!.monthlyPaise > 0 ? rupees(overview!.monthlyPaise, billOwn, locale) : priceOwn && !storeLine ? rupees(priceOwn.minor, priceOwn.currency, locale) : null
  const period = current && ['authenticated', 'active', 'pending'].includes(current.status) && current.currentEnd ? billingPeriod(current.currentEnd, current.interval === 'yearly') : null

  return (
    <div className="space-y-8 max-md:space-y-4">
      <WidgetArea area="portal.billing.summary" kind="blocks" cols={1} className="max-md:space-y-4">
        <MoneyHero key="plan">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            <div className="min-w-0">
              <HeroLabel as="h2">{t('billing.current.title')}</HeroLabel>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <div className="font-display text-3xl font-black [overflow-wrap:anywhere]">{isStore ? plan?.name ?? tenant.plan ?? '—' : 'Showcase'}</div>
                <span className={`${pill} ${status?.color ?? GREY}`}>{status?.label ?? idleLabel}</span>
              </div>
              <div className="mt-1 text-sm opacity-75">{yearly ? t('billing.current.yearly') : t('billing.current.monthly')}</div>
            </div>
            {heroPrice != null && (
              <div className="min-w-0 sm:text-end">
                <div className={heroFigure}>{heroOwn ? <bdi>{heroOwn}</bdi> : <Money value={heroPrice} whole />}</div>
                <div className="mt-1 text-xs opacity-75">{india ? t('billing.hero.perMonth') : t('billing.hero.perMonthAbroad')}</div>
              </div>
            )}
          </div>
          {tenant.pending_plan && (
            <div className="mt-4 text-sm opacity-90">
              {/* i18n-keys: controller.ecom.billing.current.* */}
              {t.rich(interval ? 'billing.current.movesToInterval' : 'billing.current.movesTo', {
                plan: planName(tenant.pending_plan),
                interval: intervalWord ?? '',
                b: chunks => <span className="font-bold">{chunks}</span>,
              })}
            </div>
          )}
          {(nextCharge || current?.paymentMethod) && (
            <HeroStats>
              {nextCharge && current && (
                <HeroStat label={t('billing.current.nextCharge')}>
                  <span className="font-sans text-base font-semibold">{t('billing.current.amountOn', { amount: rupees(current.amountPaise, current.currency, locale), date: fmtDate(nextCharge, locale) })}</span>
                  {overview?.nextCoupon && (
                    <span className="mt-0.5 block text-xs opacity-75">{t('coupons.bill.nextBack', { amount: rupees(overview.nextCoupon.paise, overview.currency, locale), codes: overview.nextCoupon.codes.join(', ') })}</span>
                  )}
                  {current.prepaid && <span className="mt-0.5 block text-xs opacity-75">{t('coupons.bill.paidUntil', { code: current.prepaid.code, date: fmtDate(current.prepaid.until, locale) })}</span>}
                </HeroStat>
              )}
              {current?.paymentMethod && (
                <HeroStat label={t('billing.current.paymentMethod')}>
                  <span className="font-sans text-base font-semibold">{METHOD[current.paymentMethod] ? t(METHOD[current.paymentMethod]) : current.paymentMethod}</span>
                </HeroStat>
              )}
            </HeroStats>
          )}
        </MoneyHero>
      </WidgetArea>

      <div data-card="" className={`${box} empty:hidden [&>*:first-child]:mt-0`}>
        {closesAt && (
          <div className={`${notice} org-rose org-burgundy-text`}>
            <p className={noticeText}>{t.rich('billing.close.notice', { date: fmtDate(closesAt, locale), strong })}</p>
            <button onClick={keepStore} disabled={busy !== null} className={`${btn} border border-transparent org-burgundy-bg ecom-sheen ${focusRing}`}>
              {t('billing.close.keep')}
            </button>
          </div>
        )}
        {current?.status === 'created' && current.checkoutUrl && (
          <div className={`${notice} org-peach`}>
            <p className={noticeText}>{t('billing.notice.approveToStart')}</p>
            <a href={current.checkoutUrl} className={primary}>
              {t('billing.approvePayment')}
            </a>
          </div>
        )}
        {current?.status === 'pending' && (
          <div className={`${notice} org-peach`}>
            <p className={noticeText}>{t.rich('billing.notice.paymentDue', { strong })}</p>
            {current.checkoutUrl && (
              <a href={current.checkoutUrl} className={`${btn} border border-border-default text-foreground hover:bg-surface-secondary ${focusRing}`}>
                {t('billing.updateMethod')}
              </a>
            )}
          </div>
        )}
        {current?.status === 'halted' && (
          <div className={`${notice} org-rose org-burgundy-text`}>
            <p className={noticeText}>
              {current.graceUntil
                ? t.rich('billing.notice.haltedGrace', { date: fmtDate(current.graceUntil, locale), strong })
                : t.rich('billing.notice.halted', { strong })}
            </p>
            <button onClick={payNow} disabled={busy !== null} className={`${btn} border border-transparent org-burgundy-bg ecom-sheen ${focusRing}`}>
              {busy === 'pay' ? t('billing.opening') : t('billing.payNow')}
            </button>
          </div>
        )}
        {pending?.checkoutUrl && (
          <div className={`${notice} org-peach`}>
            <p className={noticeText}>
              {/* i18n-keys: controller.ecom.billing.notice.* */}
              {t.rich(pendingKey, {
                total: t(perKey(pending.interval), { amount: rupees(pending.amountPaise, pending.currency, locale) }),
                date: pending.startAt ? fmtDate(pending.startAt, locale) : '',
                upfront: rupees(pending.upfrontPaise, pending.currency, locale),
                strong,
              })}
            </p>
            <a href={pending.checkoutUrl} className={primary}>
              {t('billing.approve')}
            </a>
          </div>
        )}
        {overview && overview.legacy > 0 && (
          <div className={`${notice} org-peach`}>
            <p className={noticeText}>{t('billing.notice.legacy', { count: overview.legacy })}</p>
            <Link href={`/dashboard/billing/subscribe?tenant=${encodeURIComponent(tenant.slug)}`} className={primary}>
              {t('billing.setUp')}
            </Link>
          </div>
        )}

        {lines.length > 0 && overview && (
          <div className="mt-6 first:mt-0 [&:first-child>ul]:border-t-0">
            <ul className="divide-y divide-border-default border-y border-border-default">
              {lines.map(l => {
                const st = LINE_STATUS[l.status]
                const note = lineNote(t, locale, l)
                return (
                  <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <div className="text-sm font-medium text-foreground break-words">{l.label}</div>
                      {note && <div className="text-xs text-foreground-muted mt-0.5">{note}</div>}
                      <LineCouponNote coupon={l.coupon} pricePaise={l.amountPaise} className="mt-0.5 text-xs text-foreground-secondary" />
                    </div>
                    <span className={`${pill} ${st.color}`}>{t(st.label)}</span>
                    <div className="ms-auto min-w-[5.5rem] text-end text-sm font-semibold tabular-nums text-foreground">{t('billing.priceMo', { amount: rupees(l.amountPaise, l.currency, locale) })}</div>
                  </li>
                )
              })}
            </ul>
            <div className="flex flex-wrap items-baseline justify-between gap-2 pt-3 text-sm">
              <span className="text-foreground-muted">{india ? t('billing.monthlyTotal') : t('billing.monthlyTotalAbroad')}</span>
              <span className="ms-auto text-end font-semibold text-foreground tabular-nums">
                {t('billing.priceMo', { amount: rupees(overview.monthlyPaise, overview.currency, locale) })}
                {yearly && <span className="font-normal text-foreground-muted"> · {t('billing.billedYear', { amount: rupees(overview.cyclePaise, overview.currency, locale) })}</span>}
              </span>
            </div>
          </div>
        )}

        {isStore && !storeLine && priceInrMonth != null && priceInrMonth > 0 && (
          <div className="mt-4 text-sm text-foreground-secondary">
            {priceOwn
              ? t('billing.priceMo', { amount: rupees(priceOwn.minor, priceOwn.currency, locale) })
              : india ? t.rich('billing.breakdown', breakdown(priceInrMonth)) : t.rich('billing.breakdownAbroad', breakdown(priceInrMonth))}
            {yearly && <> · {t('billing.billedYear', { amount: priceOwn ? rupees(priceOwn.minor * yearlyMonths, priceOwn.currency, locale) : inr(priceInrMonth * yearlyMonths) })}</>}
            {!current && !mandatory && <span className="text-foreground-muted"> {t('billing.startsLater')}</span>}
          </div>
        )}
        {isStore && (
          <p className="mt-4 text-sm text-foreground-secondary">
            {t.rich('billing.changePlan', { link: chunks => <a href="/dashboard/compute" className={`underline ${focusRing}`}>{chunks}</a> })}
          </p>
        )}
        {coupons}
      </div>

      {(period || storage) && (
        <WidgetArea area="portal.billing.usage" kind="blocks" cols={1} className="max-md:space-y-4">
          <div key="usage" data-card="" className={box}>
            <h2 className="mb-4 text-base font-semibold text-foreground">{t('billing.usage.title')}</h2>
            <div className="space-y-5 max-md:space-y-4">
              {period && <Meter label={t('billing.usage.cycle')} detail={t('billing.usage.daysLeft', { count: period.left })} pct={((period.days - period.left) / period.days) * 100} />}
              {storage && <Meter label={t('billing.usage.storage')} detail={t('billing.usage.storageDetail', { used: storage.usedGb.toFixed(2), cap: storage.capGb })} pct={(storage.usedGb / storage.capGb) * 100} />}
            </div>
          </div>
        </WidgetArea>
      )}

      {children}

      {closing && (
        <div className="rounded-2xl max-md:rounded-xl border border-[var(--org-rose-deep)] bg-surface-elevated p-6 max-md:p-4">
          <h2 className="org-burgundy-text text-base font-semibold mb-2">{closing.title}</h2>
          <p className="text-sm text-foreground-muted mb-4">{closing.text}</p>
          {!confirmCancel ? (
            <button
              onClick={() => setConfirmCancel(true)}
              className={`org-burgundy-text px-5 py-2.5 max-md:py-1.5 max-md:min-h-control rounded-xl max-md:rounded-full border border-[var(--org-rose-deep)] hover:bg-[var(--org-rose)] text-sm font-semibold transition-colors ${focusRing}`}
            >
              {closing.title}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-foreground">{closing.sure}</span>
              <button
                onClick={closing.run}
                disabled={busy !== null}
                className={`org-burgundy-bg border border-transparent px-4 py-2 max-md:py-1.5 max-md:min-h-control rounded-xl max-md:rounded-full hover:opacity-90 disabled:opacity-40 text-sm font-semibold transition-opacity ${focusRing}`}
              >
                {busy === 'cancel' && !canCloseOptional ? t('billing.cancel.cancelling') : closing.yes}
              </button>
              <button
                onClick={() => setConfirmCancel(false)}
                disabled={busy !== null}
                className="px-4 py-2 max-md:py-1.5 max-md:min-h-control rounded-xl max-md:rounded-full border border-border-default text-foreground-muted hover:bg-surface-secondary text-sm font-medium transition-colors"
              >
                {closing.keep}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
