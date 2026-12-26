import type { CouponBenefit } from './types'

// What a coupon is worth on a purchase, and its words. Pure: the portal shows with it what the server charges.

const r2 = (n: number) => Math.round(n * 100) / 100

/** Rupees a design costs less: a share of its price, never more than is due. Under ₹1 left is free too (Razorpay takes no less). */
export function designOffInr(b: CouponBenefit, design: 'ai' | 'theme', o: { priceInr: number; dueInr: number }): number {
  if (b.kind !== 'design' || (b.design !== 'any' && b.design !== design)) return 0
  const off = Math.min(o.dueInr, r2((o.priceInr * b.percentOff) / 100))
  return o.dueInr - off < 1 ? o.dueInr : off
}

/** Paise a month of the plan costs less. */
export function planOffPaise(b: CouponBenefit, plan: { slug: string; monthlyPaise: number }): number {
  if (b.kind !== 'plan' || (b.plans && !b.plans.includes(plan.slug))) return 0
  const off = b.percentOff != null ? (plan.monthlyPaise * b.percentOff) / 100 : (b.amountOffInr ?? 0) * 100
  return Math.min(plan.monthlyPaise, Math.max(0, Math.round(off)))
}

/**
 * A store's first payment with a coupon: its months at once, at the lower price; the subscription at the normal price
 * starts after them. A yearly bill pays its year (`yearMonths` monthly prices), of which the coupon lowers its share.
 */
export function firstPeriod(o: { interval: 'monthly' | 'yearly'; monthlyPaise: number; offPaise: number; months: number; yearMonths: number }): {
  months: number
  paise: number
  offPaise: number
} {
  const months = o.interval === 'yearly' ? 12 : o.months
  const full = o.monthlyPaise * (o.interval === 'yearly' ? o.yearMonths : o.months)
  const off = o.interval === 'yearly' ? Math.round((o.offPaise * o.yearMonths * Math.min(o.months, 12)) / 12) : o.offPaise * o.months
  return { months, paise: Math.max(0, full - off), offPaise: Math.min(full, off) }
}

/** A benefit in words: a key under `coupons.gives` (portal: controller.ecom, console: controller.console) and its values. */
export function benefitWords(b: CouponBenefit, money: (inr: number) => string): { key: string; values: Record<string, string | number> } {
  switch (b.kind) {
    case 'design':
      return b.percentOff >= 100 ? { key: `design.${b.design}.free`, values: {} } : { key: `design.${b.design}.off`, values: { percent: b.percentOff } }
    case 'plan':
      if (b.percentOff == null) return { key: 'plan.amount', values: { amount: money(b.amountOffInr ?? 0), months: b.months } }
      return b.percentOff >= 100 ? { key: 'plan.free', values: { months: b.months } } : { key: 'plan.percent', values: { percent: b.percentOff, months: b.months } }
    case 'addon':
      return { key: `addon.${b.addon}`, values: { months: b.months } }
    case 'wallet_credit':
      return { key: 'wallet', values: { amount: money(b.amountInr) } }
  }
}
