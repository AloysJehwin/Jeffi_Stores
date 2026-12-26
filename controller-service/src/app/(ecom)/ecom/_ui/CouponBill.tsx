'use client'

import { useLocale, useTranslations } from 'next-intl'
import { intlTag } from '@jeffi/i18n'
import { TicketPercent } from 'lucide-react'
import { usePlatformMoney } from '@/hooks/usePlatformMoney'
import { ADDON_INFO } from '@/lib/billing/addons'
import type { AddonBack, QuoteCoupon } from '@controller/lib/billing/coupon-preview'
import type { LineCouponView } from '@controller/lib/billing/subscription'

// What a platform coupon does to the owner's bill, in words: the plan's price (sign-up wizard, plan change), the first
// payment after approval, and a line's free months. The numbers are the server's.

/** A store's first payment with a plan coupon (billing_subscriptions.coupon.first). */
export interface FirstPayment {
  code: string
  /** The coupon's months (a yearly first period is its year). */
  months: number
  firstPaise: number
  /** Each charge after it (yearly: the year's). */
  thenPaise: number
  yearly: boolean
  startsAt: string | null
}

function useWords() {
  const locale = useLocale()
  const money = usePlatformMoney()
  return {
    rupees: (paise: number) => money(paise / 100, paise % 100 === 0 ? { fractionDigits: 0 } : undefined),
    day: (iso: string) => new Date(iso).toLocaleDateString(intlTag(locale), { day: 'numeric', month: 'long', year: 'numeric' }),
  }
}

// A span, so it may sit in a button or a sentence. Small type unless the caller sizes it.
const Line = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <span className={`flex items-start gap-2 ${/\btext-(xs|sm|base|lg)\b/.test(className) ? '' : 'text-sm'} ${className}`}>
    <TicketPercent className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
    <span className="min-w-0 break-words">{children}</span>
  </span>
)

/** The plan's price with the owner's coupon: "₹1,117 for your first month, then ₹2,235 a month", or what comes back. */
export function PlanCouponLine({ coupon, className = '' }: { coupon: QuoteCoupon | null | undefined; className?: string }) {
  const t = useTranslations('controller.ecom.coupons.bill')
  const { rupees, day } = useWords()
  if (!coupon || (!coupon.plan && !coupon.prepaidUntil)) return null
  const p = coupon.plan
  const yearly = p?.interval === 'yearly'
  let text: string | null = null
  if (p && p.firstPaise != null) {
    const then = rupees(p.cyclePaise)
    if (p.firstPaise === 0) text = yearly ? t('planFreeYear', { code: p.code, then }) : t('planFree', { code: p.code, months: p.months, then })
    else text = yearly ? t('planFirstYear', { code: p.code, first: rupees(p.firstPaise), months: p.months, then }) : t('planFirst', { code: p.code, first: rupees(p.firstPaise), months: p.months, then })
  } else if (p && p.offPaise <= 0) text = t('planNotFor', { code: p.code })
  else if (p && p.months > 0) {
    text = yearly ? t('planBackYear', { code: p.code, off: rupees(p.backPaise) }) : t('planBack', { code: p.code, off: rupees(p.backPaise), months: p.months })
  }
  return (
    <div className={`space-y-1 ${className}`}>
      {text && <Line>{text}</Line>}
      {coupon.prepaidUntil && <Line>{t('prepaid', { date: day(coupon.prepaidUntil) })}</Line>}
    </div>
  )
}

/** The payment after approval: what the first payment covers and what follows it. */
export function FirstPaymentNote({ payment: p, className = '' }: { payment: FirstPayment | null | undefined; className?: string }) {
  const t = useTranslations('controller.ecom.coupons.bill')
  const { rupees, day } = useWords()
  if (!p) return null
  const first =
    p.firstPaise === 0
      ? p.yearly
        ? t('payFreeYear', { code: p.code })
        : t('payFree', { code: p.code, months: p.months })
      : p.yearly
        ? t('payFirstYear', { code: p.code, first: rupees(p.firstPaise) })
        : t('payFirst', { code: p.code, first: rupees(p.firstPaise), months: p.months })
  const then = p.startsAt ? t(p.yearly ? 'payThenYear' : 'payThen', { then: rupees(p.thenPaise), date: day(p.startsAt) }) : null
  return <Line className={className}>{[first, then].filter(Boolean).join(' ')}</Line>
}

/** Add-ons the first checkout charges at their price and gives back after charges (after a first payment: the next ones). */
export function AddonBacksNote({ backs, afterFirst = false, className = '' }: { backs: AddonBack[] | null | undefined; afterFirst?: boolean; className?: string }) {
  const t = useTranslations('controller.ecom.coupons.bill')
  const { rupees } = useWords()
  if (!backs?.length) return null
  return (
    <div className={`space-y-1 ${className}`}>
      {backs.map(b => {
        const key = b.yearly ? (afterFirst ? 'payAddonBackYearThen' : 'payAddonBackYear') : afterFirst ? 'payAddonBackThen' : 'payAddonBack'
        return <Line key={`${b.id}-${b.code}`}>{t(key, { addon: ADDON_INFO[b.id].name, amount: rupees(b.backPaise), code: b.code, months: b.months })}</Line>
      })}
    </div>
  )
}

/** An add-on ticked at sign-up that a coupon makes free for months. */
export function AddonCouponNote({ coupon, className = '' }: { coupon: { code: string; months: number } | null | undefined; className?: string }) {
  const t = useTranslations('controller.ecom.coupons.bill')
  if (!coupon) return null
  return <Line className={className}>{t('addonFree', { code: coupon.code, months: coupon.months })}</Line>
}

/**
 * A line's coupon: free until a day, free for its next charges, or (offPaise below the price) what comes back. On a
 * yearly bill its months come back once, after the next yearly charge (backPaise: how much, when known).
 */
export function LineCouponNote({ coupon, pricePaise, className = '' }: { coupon: (LineCouponView & { offPaise?: number; backPaise?: number }) | null | undefined; pricePaise?: number; className?: string }) {
  const t = useTranslations('controller.ecom.coupons.bill')
  const { rupees, day } = useWords()
  if (!coupon) return null
  if (coupon.freeUntil) return <Line className={className}>{t('freeUntil', { code: coupon.code, date: day(coupon.freeUntil) })}</Line>
  if (coupon.monthsLeft <= 0) return null
  if (coupon.yearly) {
    if (coupon.backPaise == null) return <Line className={className}>{t('freeNextYear', { code: coupon.code, months: Math.min(coupon.monthsLeft, 12) })}</Line>
    return <Line className={className}>{coupon.backPaise > 0 ? t('planBackYear', { code: coupon.code, off: rupees(coupon.backPaise) }) : t('planNotFor', { code: coupon.code })}</Line>
  }
  const part = coupon.offPaise != null && pricePaise != null && coupon.offPaise < pricePaise
  if (part && !(coupon.offPaise! > 0)) return <Line className={className}>{t('planNotFor', { code: coupon.code })}</Line>
  return (
    <Line className={className}>
      {part ? t('planBack', { code: coupon.code, off: rupees(coupon.offPaise!), months: coupon.monthsLeft }) : t('freeNext', { code: coupon.code, months: coupon.monthsLeft })}
    </Line>
  )
}
