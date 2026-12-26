'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import type { AdFreeState } from '@controller/lib/ecom/ad-free-state'
import { LineCouponNote } from '../../_ui/CouponBill'

const fmtDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
// A button label carrying a price: one line on desktop, wraps on phones so the amount is never cut.
const clip = (text: string) => <span className="block truncate max-sm:whitespace-normal">{text}</span>

// Remove-ads add-on: stores show Google ads by default; ad-free is a line on the workspace's subscription.
export default function AdFreeCard({ initial, tenantSlug }: { initial: AdFreeState; tenantSlug: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { showToast } = useToast()
  const [s, setS] = useState(initial)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  async function act(action: 'add' | 'remove' | 'decline_request') {
    setBusy(true)
    let leaving = false
    try {
      const res = await fetch(`/api/ecom/billing/ad-free?tenant=${encodeURIComponent(tenantSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('billing.adFree.updateFailed'), 'error')
        return
      }
      if (data.checkoutUrl) {
        leaving = true
        showToast(t('billing.toast.openingApprove'), 'info')
        window.location.href = data.checkoutUrl
        return
      }
      setS(data)
      if (action === 'add') showToast(t('billing.adFree.added'), 'success')
      if (action === 'remove') showToast(data.endsAt ? t('billing.adFree.endsOn', { date: fmtDate(data.endsAt, locale) }) : t('billing.adFree.removed'), 'success')
    } catch {
      showToast(t('billing.toast.network'), 'error')
    } finally {
      if (!leaving) setBusy(false)
      setConfirming(false)
    }
  }

  const btn = 'ecom-focus inline-block max-md:inline-flex max-md:items-center max-md:justify-center max-w-full shrink-0 text-center px-4 py-2 max-md:py-1.5 max-md:min-h-control rounded-xl max-md:rounded-full text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
  const primary = `${btn} border border-transparent ecom-accent-bg ecom-sheen`
  const ghost = `${btn} border border-border-default text-foreground hover:bg-surface-secondary`
  const price = t('billing.priceMonth', { amount: inr(s.priceInr) })
  // On phones the button keeps to one line: the price stands in the text above it.
  const label = (full: string, short: string) => (
    <>
      <span className="block min-w-0 truncate md:hidden">{short}</span>
      <span className="block truncate max-md:hidden">{full}</span>
    </>
  )
  const priceLine = <div className="mt-0.5 text-sm font-semibold text-foreground md:hidden">{price}</div>

  const removeControl = confirming ? (
    <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-3">
      <span className="text-sm text-foreground">{t('billing.adFree.confirmRemove')}</span>
      <button onClick={() => act('remove')} disabled={busy} className={primary}>
        {busy ? t('billing.removing') : t('billing.remove')}
      </button>
      <button onClick={() => setConfirming(false)} disabled={busy} className={ghost}>
        {t('billing.keepIt')}
      </button>
    </div>
  ) : (
    <button onClick={() => setConfirming(true)} disabled={busy} className={`${ghost} ms-auto`}>
      {t('billing.remove')}
    </button>
  )

  let body
  if (s.lineStatus === 'awaiting_payment') {
    body = (
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-lg font-bold text-foreground">{t('billing.waiting')}</div>
          <div className="text-sm text-foreground-muted mt-0.5">
            {s.checkoutUrl ? t('billing.adFree.pendingApprove', { price }) : t('billing.adFree.pendingWait', { price })}
          </div>
        </div>
        {s.checkoutUrl && (
          <a href={s.checkoutUrl} className={primary}>
            {t('billing.approvePayment')}
          </a>
        )}
        {removeControl}
      </div>
    )
  } else if (s.lineStatus === 'ending') {
    body = (
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-lg font-bold text-foreground">{s.endsAt ? t('billing.adFree.until', { date: fmtDate(s.endsAt, locale) }) : t('billing.adFree.ending')}</div>
          <div className="text-sm text-foreground-muted mt-0.5">{t('billing.adFree.endingText')}</div>
          {priceLine}
        </div>
        <button onClick={() => act('add')} disabled={busy} title={t('billing.adFree.keep', { price })} className={`${primary} ms-auto max-md:w-full`}>
          {label(t('billing.adFree.keep', { price }), t('billing.keepIt'))}
        </button>
      </div>
    )
  } else if (s.lineStatus === 'legacy_wallet') {
    body = (
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-lg font-bold text-foreground">{s.until ? t('billing.adFree.until', { date: fmtDate(s.until, locale) }) : t('billing.adFree.title')}</div>
          <div className="text-sm text-foreground-muted mt-0.5">{t('billing.adFree.walletText')}</div>
        </div>
        <Link href={`/dashboard/billing/subscribe?tenant=${encodeURIComponent(tenantSlug)}`} className={`${primary} ms-auto`}>
          {t('billing.setUp')}
        </Link>
      </div>
    )
  } else if (s.lineStatus === 'trial' && s.coupon) {
    // Free months of a coupon: it ends by itself; adding it keeps it afterwards.
    body = (
      <div className="space-y-4">
        <div className="min-w-0">
          <div className="text-lg font-bold text-foreground">{t('billing.adFree.title')}</div>
          <LineCouponNote coupon={s.coupon} className="mt-0.5 text-sm text-foreground-secondary" />
        </div>
        <button onClick={() => act('add')} disabled={busy} title={t('billing.addToSubscription', { price })} className={`${primary} max-md:w-full`}>
          {busy ? clip(t('billing.adding')) : label(t('billing.addToSubscription', { price }), t('billing.addShort'))}
        </button>
      </div>
    )
  } else if (s.lineStatus === 'active' || s.lineStatus === 'trial') {
    body = (
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-lg font-bold text-foreground">{t('billing.adFree.title')}</div>
          <div className="text-sm text-foreground-muted mt-0.5">{t('billing.onSubscriptionPrice', { price })}</div>
          <LineCouponNote coupon={s.coupon} className="mt-0.5 text-sm text-foreground-secondary" />
        </div>
        {removeControl}
      </div>
    )
  } else {
    const offerKey = !s.active ? 'billing.adFree.offer' : s.until ? 'billing.adFree.offerUntil' : 'billing.adFree.offerKeep'
    body = (
      <div className="space-y-4">
        {s.requested && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-surface-secondary px-4 py-3">
            <p className="min-w-0 flex-1 basis-48 text-sm text-foreground">{t('billing.chosenAtSignup')}</p>
            <button onClick={() => act('decline_request')} disabled={busy} className="shrink-0 text-sm font-medium text-foreground-muted hover:text-foreground disabled:opacity-50">
              {t('billing.notNow')}
            </button>
          </div>
        )}
        <p className="text-sm text-foreground-secondary">
          {/* i18n-keys: controller.ecom.billing.adFree.* */}
          {t.rich(offerKey, {
            date: s.until ? fmtDate(s.until, locale) : '',
            amount: inr(s.priceInr),
            b: chunks => <span className="font-semibold text-foreground">{chunks}</span>,
          })}
        </p>
        <button onClick={() => act('add')} disabled={busy} title={t('billing.addToSubscription', { price })} className={`${primary} max-md:w-full`}>
          {busy ? clip(t('billing.adding')) : label(t('billing.addToSubscription', { price }), t('billing.addShort'))}
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
      <h2 className="text-sm font-semibold text-foreground-muted uppercase tracking-widest mb-4">{t('billing.adFree.heading')}</h2>
      {body}
    </div>
  )
}
