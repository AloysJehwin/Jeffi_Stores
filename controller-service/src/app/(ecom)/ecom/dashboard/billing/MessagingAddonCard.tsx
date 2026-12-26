'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import type { MessagingAddonState } from '@controller/lib/ecom/messaging-addon-state'
import { LineCouponNote } from '../../_ui/CouponBill'

type Channel = 'sms' | 'whatsapp'

const CHANNEL_LABEL: Record<Channel, string> = { sms: 'SMS', whatsapp: 'WhatsApp' }
const TIER_LABEL = { sms: 'SMS', whatsapp: 'WhatsApp', both: 'SMS & WhatsApp' } as const

const fmtDate = (iso: string, locale: string) =>
  new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
// A button label carrying a price: one line on desktop, wraps on phones so the amount is never cut.
const clip = (text: string) => <span className="block truncate max-sm:whitespace-normal">{text}</span>

// SMS & WhatsApp add-on: a monthly line on the workspace's subscription for the store's own sender numbers (message
// usage is billed from the wallet as before). A store sends only once it is on and Jeffi has assigned the numbers.
export default function MessagingAddonCard({ initial, tenantSlug }: { initial: MessagingAddonState; tenantSlug: string }) {
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { showToast } = useToast()
  const [s, setS] = useState(initial)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const price = t('billing.priceMonth', { amount: inr(s.priceInr) })
  const covered: Channel[] = s.active ? (s.tier === 'both' ? ['sms', 'whatsapp'] : s.tier === 'none' ? [] : [s.tier]) : []
  const onBill = s.lineStatus === 'active' || s.lineStatus === 'trial' || s.lineStatus === 'ending' || s.lineStatus === 'legacy_wallet'
  // An older single-channel add-on can move to both channels.
  const partial = s.active && (s.tier === 'sms' || s.tier === 'whatsapp') && s.lineStatus !== 'awaiting_payment'

  async function act(action: 'add' | 'remove' | 'decline_request') {
    setBusy(true)
    let leaving = false
    try {
      const res = await fetch(`/api/ecom/billing/messaging-addon?tenant=${encodeURIComponent(tenantSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || t('billing.sms.updateFailed'), 'error')
        return
      }
      if (data.checkoutUrl) {
        leaving = true
        showToast(t('billing.toast.openingApprove'), 'info')
        window.location.href = data.checkoutUrl
        return
      }
      setS(data)
      if (action === 'add') showToast(t('billing.sms.added'), 'success')
      if (action === 'remove') showToast(data.endsAt ? t('billing.sms.endsOn', { date: fmtDate(data.endsAt, locale) }) : t('billing.sms.removed'), 'success')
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

  const removeControl = confirming ? (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm text-foreground">{t('billing.sms.confirmRemove')}</span>
      <button onClick={() => act('remove')} disabled={busy} className={primary}>
        {busy ? t('billing.removing') : t('billing.remove')}
      </button>
      <button onClick={() => setConfirming(false)} disabled={busy} className={ghost}>
        {t('billing.keepIt')}
      </button>
    </div>
  ) : (
    <button onClick={() => setConfirming(true)} disabled={busy} className={ghost}>
      {t('billing.remove')}
    </button>
  )

  // On phones the button keeps to one line: the price stands in the text above it.
  const label = (full: string, short: string) => (
    <>
      <span className="block min-w-0 truncate md:hidden">{short}</span>
      <span className="block truncate max-md:hidden">{full}</span>
    </>
  )
  const addLabel = partial ? t('billing.sms.switchBoth', { price }) : t('billing.addToSubscription', { price })
  const add = (
    <div className="space-y-4">
      <p className="text-sm text-foreground-secondary">{t('billing.sms.pitch', { price })}</p>
      <button onClick={() => act('add')} disabled={busy} title={addLabel} className={`${primary} max-md:w-full`}>
        {busy ? clip(t('billing.adding')) : label(addLabel, partial ? t('billing.sms.switchBothShort') : t('billing.addShort'))}
      </button>
    </div>
  )

  const tierLabel = s.tier === 'none' ? TIER_LABEL.both : TIER_LABEL[s.tier]
  let headline: string = tierLabel
  let sub: string = t('billing.onSubscriptionPrice', { price })
  let control: ReactNode = removeControl
  // The keep or add button fills the card on phones, its price on a line of its own above it.
  let wide = false
  if (s.lineStatus === 'ending') {
    headline = s.endsAt ? t('billing.sms.tierUntil', { tier: tierLabel, date: fmtDate(s.endsAt, locale) }) : tierLabel
    sub = t('billing.sms.endingText')
    wide = true
    control = (
      <button onClick={() => act('add')} disabled={busy} title={t('billing.keepItPrice', { price })} className={`${primary} max-md:w-full`}>
        {label(t('billing.keepItPrice', { price }), t('billing.keepIt'))}
      </button>
    )
  } else if (s.lineStatus === 'trial' && s.coupon) {
    // Free months of a coupon: it ends by itself; adding it keeps it afterwards.
    sub = ''
    wide = true
    control = (
      <button onClick={() => act('add')} disabled={busy} title={t('billing.addToSubscription', { price })} className={`${primary} max-md:w-full`}>
        {label(t('billing.addToSubscription', { price }), t('billing.addShort'))}
      </button>
    )
  } else if (s.lineStatus === 'legacy_wallet') {
    headline = s.until ? t('billing.sms.tierUntil', { tier: tierLabel, date: fmtDate(s.until, locale) }) : tierLabel
    sub = t('billing.sms.walletText')
    control = (
      <Link href={`/dashboard/billing/subscribe?tenant=${encodeURIComponent(tenantSlug)}`} className={primary}>
        {t('billing.setUp')}
      </Link>
    )
  } else if (!onBill) {
    // Still entitled from before, with nothing on the subscription.
    sub = s.until ? t('billing.sms.activeUntil', { date: fmtDate(s.until, locale) }) : t('billing.sms.addToKeep')
    wide = !partial
    control = partial ? null : (
      <button onClick={() => act('add')} disabled={busy} title={t('billing.addToSubscription', { price })} className={`${primary} max-md:w-full`}>
        {label(t('billing.addToSubscription', { price }), t('billing.addShort'))}
      </button>
    )
  }

  return (
    <div className="rounded-2xl border border-border-default bg-surface-elevated p-6 max-md:p-4">
      <h2 className="text-sm font-semibold text-foreground-muted uppercase tracking-widest mb-4">{TIER_LABEL.both}</h2>
      {s.lineStatus === 'awaiting_payment' ? (
        <div className="flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 basis-48">
            <div className="text-lg font-bold text-foreground">{t('billing.waiting')}</div>
            <div className="text-sm text-foreground-muted mt-0.5">
              {s.checkoutUrl ? t('billing.sms.pendingApprove', { price }) : t('billing.sms.pendingWait', { price })}
            </div>
          </div>
          <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-3">
            {s.checkoutUrl && (
              <a href={s.checkoutUrl} className={primary}>
                {t('billing.approvePayment')}
              </a>
            )}
            {removeControl}
          </div>
        </div>
      ) : onBill || covered.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="min-w-0 flex-1 basis-48">
              <div className="text-lg font-bold text-foreground">{headline}</div>
              {sub && <div className="text-sm text-foreground-muted mt-0.5">{sub}</div>}
              <LineCouponNote coupon={s.coupon} className="mt-0.5 text-sm text-foreground-secondary" />
              {wide && <div className="mt-0.5 text-sm font-semibold text-foreground md:hidden">{price}</div>}
            </div>
            {control && <div className={`ms-auto flex max-w-full flex-wrap justify-end gap-2${wide ? ' max-md:w-full' : ''}`}>{control}</div>}
          </div>
          <ul className="space-y-1.5">
            {covered.map(ch => {
              const ok = s.entitlement[ch] === 'ok'
              return (
                <li key={ch} className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-[var(--org-sage-deep)]' : 'bg-[var(--org-gold)]'}`} aria-hidden />
                  <span className="font-medium text-foreground">{CHANNEL_LABEL[ch]}</span>
                  <span className="text-foreground-muted">{ok ? t('billing.sms.numberAssigned') : t('billing.sms.waitingNumber')}</span>
                </li>
              )
            })}
          </ul>
          {partial && add}
        </div>
      ) : (
        <>
          {s.requested && (
            <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl bg-surface-secondary px-4 py-3">
              <p className="min-w-0 flex-1 basis-48 text-sm text-foreground">{t('billing.chosenAtSignup')}</p>
              <button onClick={() => act('decline_request')} disabled={busy} className="shrink-0 text-sm font-medium text-foreground-muted hover:text-foreground disabled:opacity-50">
                {t('billing.notNow')}
              </button>
            </div>
          )}
          <p className="text-sm text-foreground-secondary mb-4">{t('billing.sms.about')}</p>
          {add}
        </>
      )}
    </div>
  )
}
