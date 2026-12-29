'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { BadgePercent, Gift, Loader2, X } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { OwnerCoupon } from '@controller/lib/platform-coupons/types'
import { useBenefitText, useCouponDay } from '../../_ui/CouponField'
import { couponsChanged, linkTold, onCouponsChanged, readCouponOffer, takeCoupon, type CouponOffer } from '../../_ui/coupons'
import { errorCls, primaryBtn } from '../ui'
import { studioGet, type DesignQuote, type StudioView } from './api'
import { paysHere } from './pay'

// The AI site design at half price, paid for in Your site and built at once (free for owners promised it before payment
// moved there), announced once when the owner starts onboarding: a card that springs in at the corner with a burst of
// sparkles. Never blocks the page (no overlay, no focus trap) and can be dismissed. On phones it stands in the page above
// the step, one sentence with the price and its ×, so it covers no button and leaves the step in view.
// One card for all of it: with a coupon for the design it says what the owner really pays; without one it offers a coupon the
// portal has for them, also to somebody who has seen the gift; else the gift.

const SEEN_KEY = 'jeffi:studio-gift-seen'
/** The code of the coupon offered last. */
const OFFERED_KEY = 'jeffi:coupon-offered'

// i18n-keys: controller.ecom.coupons.refused.*

const SPARKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2 + (i % 2 ? 0.2 : -0.1)
  const dist = 46 + (i % 3) * 16
  return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, size: i % 3 === 0 ? 7 : 5, delay: 0.25 + (i % 4) * 0.04, star: i % 3 === 0 }
})
const SPARK_COLORS = ['var(--org-burgundy)', 'var(--org-gold)', 'var(--org-sage-deep)', 'var(--org-rose-deep)']

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

/** The design's prices, when the owner pays for it in Your site (else it is free once the plan is paid). */
const quoteOf = (v: StudioView): DesignQuote | null => (paysHere(v) && v.quote) || null
/** The design a coupon of theirs makes cheaper: the AI's, or only a ready-made theme. */
const couponOn = (q: DesignQuote | null): 'ai' | 'theme' | null => (q?.ai.couponInr ? 'ai' : q?.theme.couponInr ? 'theme' : null)

export default function GiftCard({ seen, onSeen }: { seen: boolean; onSeen: () => void }) {
  const t = useTranslations('controller.ecom')
  const reduce = useReducedMotion()
  const money = usePlatformMoney()
  const words = useBenefitText()
  const day = useCouponDay()
  const phone = useIsMobile()
  const [open, setOpen] = useState(false)
  const [quote, setQuote] = useState<DesignQuote | null>(null)
  const [offer, setOffer] = useState<CouponOffer | null>(null)
  /** The offered coupon, once taken. */
  const [got, setGot] = useState<OwnerCoupon | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const later = useRef<HTMLButtonElement>(null)
  // On phones, where there is no "Got it", focus goes to the ×.
  const close = useRef<HTMLButtonElement>(null)
  const reading = useRef<Promise<void> | null>(null)
  const cheaper = couponOn(quote)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      await linkTold()
      const giftSeen = seen || recall(SEEN_KEY) === '1'
      const found = await readCouponOffer()
      const fresh = found && recall(OFFERED_KEY) !== found.code ? found : null
      if (cancelled || (giftSeen && !fresh)) return
      const v = await studioGet().catch(() => null)
      if (cancelled || v?.allowance?.free !== 'available' || v.allowance.designPaid) return
      const q = quoteOf(v)
      // One for the design only is no use to an owner who pays nothing for it here.
      const offered = fresh && !couponOn(q) && (q || fresh.benefits.some(b => b.kind !== 'design')) ? fresh : null
      if (giftSeen && !offered) return
      setQuote(q)
      setOffer(offered)
      // A moment after the wizard settles, so it reads as a gift rather than an error.
      setTimeout(() => {
        if (cancelled) return
        setOpen(true)
        if (offered) remember(OFFERED_KEY, offered.code)
      }, 900)
    })()
    return () => {
      cancelled = true
    }
    // Once per mount: `seen` flips to true right after it shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // An offer alone doesn't tell the gift: that one still comes, on the next visit.
  const told = open && (!offer || !!cheaper)
  useEffect(() => {
    if (!told) return
    remember(SEEN_KEY, '1')
    onSeen()
  }, [told, onSeen])

  // A coupon came or went while the card is up (typed at the payment, given back): the price it names follows.
  useEffect(() => {
    if (!open) return
    return onCouponsChanged(() => {
      reading.current = studioGet().then(
        v => (v.allowance.designPaid ? setOpen(false) : setQuote(quoteOf(v))),
        () => {}
      )
    })
  }, [open])

  async function take() {
    if (!offer) return
    setBusy(true)
    setError(null)
    const r = await takeCoupon(offer.code, 'offer')
    if ('coupon' in r) {
      couponsChanged()
      // The new price first, so the card changes once.
      await reading.current
      setGot(r.coupon)
      const next = later.current ?? close.current
      next?.focus()
    } else setError('reason' in r ? t(`coupons.refused.${r.reason}`) : t('coupons.failed'))
    setBusy(false)
  }

  const inr = (n: number) => money(n, { fractionDigits: 0 })
  const b = (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>
  const s = (chunks: ReactNode) => <s>{chunks}</s>
  const offering = !!offer && !cheaper && !got
  let heading = quote ? t('studio.gift.offerHeading') : t('studio.gift.heading')
  let title: string
  let body: ReactNode
  // On phones the card is one sentence with the price.
  let short: ReactNode
  if (cheaper && quote) {
    const line = quote[cheaper]
    const sums = { code: line.couponCode ?? '', price: inr(line.totalInr), list: inr(line.listInr), b, s }
    if (cheaper === 'ai') {
      title = line.totalInr ? t('studio.gift.aiFor', { price: sums.price }) : t('coupons.gives.design.ai.free')
      body = t.rich('studio.gift.aiCoupon', sums)
    } else {
      title = line.totalInr ? t('studio.gift.themeFor', { price: sums.price }) : t('coupons.gives.design.theme.free')
      body = t.rich('studio.gift.themeCoupon', sums)
    }
    short = line.totalInr ? t.rich(cheaper === 'ai' ? 'studio.gift.phoneHalf' : 'studio.gift.phoneTheme', sums) : title
  } else if (got) {
    heading = t('studio.gift.heading')
    title = t('coupons.link.taken', { code: got.code })
    const gives = [...got.benefits.map(x => words(x.benefit)), ...(got.usableUntil ? [t('coupons.until', { date: day(got.usableUntil) })] : [])].join(' · ')
    body = gives
    short = `${title} · ${gives}`
  } else if (offer) {
    heading = t('studio.gift.heading')
    title = offer.benefits.map(words).join(' · ')
    body = (
      <>
        {t.rich('studio.gift.offerBody', { code: offer.code, b })} {offer.endsAt && t('studio.gift.takeBy', { date: day(offer.endsAt) })}
      </>
    )
    short = title
  } else if (quote) {
    title = t('studio.gift.halfTitle')
    body = t.rich('studio.gift.halfBody', { list: inr(quote.ai.listInr), price: inr(quote.ai.priceInr), b, s })
    short = t.rich('studio.gift.phoneHalf', { list: inr(quote.ai.listInr), price: inr(quote.ai.priceInr), b, s })
  } else {
    title = t('studio.gift.title')
    body = t.rich('studio.gift.body', { b })
    short = t('studio.gift.phoneFree')
  }
  const failure = offering && error && <p role="alert" className={`mt-1.5 break-words text-sm ${errorCls}`}>{error}</p>

  return (
    <AnimatePresence>
      {open && (
        <motion.aside
          role="status"
          aria-live="polite"
          aria-label={heading}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 48, scale: 0.86, rotate: -4 }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1, rotate: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.94 }}
          transition={reduce ? { duration: 0.2 } : { type: 'spring', stiffness: 260, damping: 18 }}
          className="fixed z-50 bottom-4 end-4 start-4 sm:start-auto sm:bottom-6 sm:end-6 sm:w-[22rem] pb-[env(safe-area-inset-bottom)] max-md:static max-md:mb-4 max-md:pb-0"
        >
          <div className={`relative overflow-visible rounded-3xl max-md:rounded-2xl border border-[var(--org-apricot)] bg-surface-elevated shadow-[0_18px_50px_-12px_rgb(42_16_22/0.35)] ${phone ? 'py-2.5 ps-4 pe-12' : 'p-5 pe-11'}`}>
            <button
              ref={close}
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t('studio.gift.dismiss')}
              className={`ecom-focus hit-44 absolute inline-flex h-8 w-8 items-center justify-center rounded-full text-foreground-muted ecom-hover hover:text-foreground ${phone ? 'end-2 top-1/2 -translate-y-1/2' : 'end-3 top-3'}`}
            >
              <X className="h-4 w-4" />
            </button>
            {phone ? (
              <>
                <p className="break-words text-sm text-foreground-secondary">
                  {short}
                  {offering && (
                    <>
                      {' '}
                      <button type="button" onClick={() => void take()} disabled={busy} className="ecom-focus relative font-semibold text-foreground underline underline-offset-2 hit-44 disabled:opacity-50">
                        {t('studio.gift.take')}
                      </button>
                    </>
                  )}
                </p>
                {failure}
              </>
            ) : (
            <div className="flex items-start gap-4">
              <div className="relative shrink-0">
                <motion.span
                  className="org-peach relative z-10 inline-flex h-12 w-12 items-center justify-center rounded-2xl"
                  animate={reduce ? undefined : { rotate: [0, -12, 10, -6, 0], scale: [1, 1.08, 1] }}
                  transition={reduce ? undefined : { delay: 0.35, duration: 0.8, ease: 'easeInOut' }}
                >
                  <Gift className="h-6 w-6 org-brown" />
                </motion.span>
                {!reduce &&
                  SPARKS.map((s, i) => (
                    <motion.span
                      key={i}
                      aria-hidden
                      className="pointer-events-none absolute left-1/2 top-1/2"
                      style={{ width: s.size, height: s.size, marginLeft: -s.size / 2, marginTop: -s.size / 2, background: SPARK_COLORS[i % SPARK_COLORS.length], borderRadius: s.star ? 1 : 999, rotate: s.star ? 45 : 0 }}
                      initial={{ x: 0, y: 0, opacity: 0, scale: 0.4 }}
                      animate={{ x: s.x, y: s.y, opacity: [0, 1, 1, 0], scale: [0.4, 1, 0.9, 0.6] }}
                      transition={{ delay: s.delay, duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
                    />
                  ))}
              </div>
              <div className="min-w-0">
                <div className="org-brown text-[11px] font-bold uppercase tracking-[0.18em]">{heading}</div>
                <p className="mt-1 break-words font-display text-lg font-black leading-snug text-foreground">{title}</p>
                <p className="mt-1.5 break-words text-sm text-foreground-secondary">{body}</p>
                {failure}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  {offering && (
                    <button type="button" onClick={() => void take()} disabled={busy} className={primaryBtn}>
                      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {t('studio.gift.take')}
                    </button>
                  )}
                  <button ref={later} type="button" onClick={() => setOpen(false)} className="ecom-focus text-sm font-semibold org-brown hover:underline">
                    {offering ? t('billing.notNow') : t('studio.gift.gotIt')}
                  </button>
                </div>
              </div>
            </div>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

/** The step's standing reminder: still free (or half price, paid for here), being used, already used, or paid for. */
export function FreeChip({ free, pay }: { free: 'available' | 'resume' | 'used' | null; pay?: 'here' | 'theme' | 'paid' }) {
  const t = useTranslations('controller.ecom')
  if (!free) return null
  const done = free === 'used'
  const label =
    pay === 'paid'
      ? done
        ? t('studio.gift.paidUsed')
        : t('studio.gift.paidChip')
      : (pay === 'here' || pay === 'theme') && free === 'available'
        ? t('studio.gift.halfChip')
        : free === 'available'
          ? t('studio.gift.freeAvailable')
          : free === 'resume'
            ? t('studio.gift.freeInProgress')
            : t('studio.gift.freeUsed')
  const Icon = pay === 'paid' ? BadgePercent : Gift
  return (
    <span title={label} className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${done ? 'bg-surface-secondary text-foreground-muted' : 'org-peach org-brown'}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </span>
  )
}
