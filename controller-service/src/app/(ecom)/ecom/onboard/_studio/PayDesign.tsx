'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Gift, Loader2, Sparkles } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import CouponField from '../../_ui/CouponField'
import { errorCls, ghostBtn, primaryBtn, secondaryBtn } from '../ui'
import { DirectionLook } from './DirectionsStep'
import { StudioError, isPriceChanged, studioErrorText, studioGet, type DesignQuote, type SessionView, type StudioView } from './api'
import { useCouponLine } from './coupon-line'
import { payForDesign } from './pay'

// The studio's last step for a store whose design isn't paid for: the look, its price (half its worth, as a gift to new
// stores, less a coupon), and the payment. The AI starts building the moment it is paid, or at once when a coupon makes it
// free; without it the owner carries on and designs the site in Site Builder.
export default function PayDesign({
  session,
  quote,
  storeName,
  pricing,
  onPrice,
  onPaid,
  onBack,
  onSelf,
  onTheme,
  onOffline,
}: {
  session: SessionView
  quote: DesignQuote
  storeName: string
  /** The price is being read again (onPrice): a coupon came or went. */
  pricing: boolean
  onPrice: () => Promise<StudioView | null>
  /** Paid: the studio, its build started (or about to). */
  onPaid: (v: StudioView) => void
  onBack: () => void
  /** Builds the site in Site Builder instead. */
  onSelf: () => void
  /** Set when a theme is paid for: back to it instead, as it costs nothing more. */
  onTheme?: () => void
  /** Online payment turned out to be off for this owner: the design is built once the plan is paid instead. */
  onOffline: () => void
}) {
  const t = useTranslations('controller.ecom')
  const money = usePlatformMoney()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const look = session.direction!
  const pages = (session.plan?.pages ?? []).filter(p => p.enabled).length
  const line = quote.ai
  const coupon = useCouponLine()(line)
  const free = !line.totalInr
  const inr = (n: number) => money(Math.round(n), { fractionDigits: 0 })
  const strike = (chunks: ReactNode) => <s>{chunks}</s>
  const strong = (chunks: ReactNode) => <strong className="font-semibold text-foreground">{chunks}</strong>

  async function pay() {
    setBusy(true)
    setError(null)
    try {
      const v = await payForDesign('ai', { pay: quote.pay, total: quote.ai.totalInr, description: t('studio.pay.checkoutAi') })
      if (v) onPaid(v)
    } catch (e) {
      const code = e instanceof StudioError ? e.code : undefined
      if (code === 'pay_offline') return onOffline()
      if (code === 'not_ready') return onBack()
      // Paid meanwhile (another tab), or built free after all: the studio shows which.
      if (code === 'paid' || code === 'promised') {
        const v = await studioGet().catch(() => null)
        if (v) return onPaid(v)
      }
      // A coupon used or taken in another tab: the new price, and the owner presses again.
      if (isPriceChanged(e)) {
        const v = await onPrice()
        if (v?.quote) setError(t('showcase.picture.priceChanged', { price: inr(v.quote.ai.totalInr) }))
        return
      }
      setError(e instanceof StudioError ? studioErrorText(t, e.message) : t('studio.pay.checkoutFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <link rel="stylesheet" href={look.fontsHref} />
      <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="org-square overflow-hidden rounded-2xl border-2 border-[var(--org-accent)] bg-surface-elevated">
          <DirectionLook d={look} storeName={storeName} />
        </div>
        <div className="min-w-0">
          <span className="org-blush org-ink-soft inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold">
            <Gift className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{t('studio.pay.badge')}</span>
          </span>
          <h3 className="mt-3 font-display text-xl font-black text-foreground">{t('studio.pay.title')}</h3>
          <p className="mt-1 break-words text-sm font-semibold text-foreground">{t('studio.saved.look', { style: look.name, count: pages })}</p>
          <div aria-live="polite" aria-busy={pricing}>
            <p className="mt-3 text-base text-foreground-secondary">{t.rich('studio.pay.worth', { list: inr(line.listInr), price: inr(line.priceInr), s: strike, b: strong })}</p>
            {line.creditInr > 0 && <p className="mt-1 text-sm text-foreground-secondary">{t('studio.pay.credit', { amount: inr(line.creditInr) })}</p>}
            {coupon && <p className="mt-1 break-words text-sm font-semibold text-foreground">{coupon}</p>}
            <p className={`mt-1 ${coupon ? 'text-sm text-foreground-secondary' : 'text-xs text-foreground-muted'}`}>
              {free ? t('studio.pay.nothing') : quote.pay === 'india' ? t('studio.pay.gst', { gst: money(line.gstInr, { fractionDigits: 2 }), total: inr(line.totalInr) }) : t('studio.pay.card', { total: inr(line.totalInr) })}
            </p>
          </div>
          <CouponField from="your_site" kinds={['design']} onChange={() => void onPrice()} className="mt-4 max-w-md" />
          <p className="mt-3 max-w-prose text-sm text-foreground-secondary">{free ? t('studio.pay.bodyFree') : t('studio.pay.body')}</p>
          {error && (
            <p role="alert" className={`mt-3 break-words text-sm ${errorCls}`}>
              {error}
            </p>
          )}
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} disabled={busy} className={ghostBtn}>
          <ArrowLeft className="h-4 w-4" /> {t('studio.phase.direction')}
        </button>
        {/* On phones the main button comes first and the long second choice is a text link under it. */}
        <div className="flex flex-wrap items-center gap-3 max-md:w-full max-md:flex-col max-md:items-stretch max-md:gap-1">
          <button type="button" onClick={onTheme ?? onSelf} disabled={busy} className={`${secondaryBtn} max-md:hidden`}>
            {onTheme ? t('studio.pay.backToTheme') : t('studio.pay.self')}
          </button>
          <button type="button" onClick={() => void pay()} disabled={busy || pricing} className={`${primaryBtn} max-sm:w-full`}>
            {busy || pricing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {free ? t('studio.pay.buildFree') : t('studio.pay.pay', { amount: inr(line.totalInr) })}
          </button>
          <button type="button" onClick={onTheme ?? onSelf} disabled={busy} className="ecom-focus inline-flex min-h-control items-center justify-center px-2 text-center text-sm font-semibold text-foreground-secondary underline underline-offset-2 hover:text-foreground disabled:opacity-40 md:hidden">
            {onTheme ? t('studio.pay.backToTheme') : t('studio.pay.self')}
          </button>
        </div>
      </div>
    </div>
  )
}
