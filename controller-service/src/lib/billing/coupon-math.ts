import type { BillingInterval } from '@controller/lib/payments/razorpay-subscriptions'
import { firstPeriod, planOffPaise } from '@controller/lib/platform-coupons/terms'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'
import { YEARLY_MULTIPLIER } from './lines'

// What platform coupons do to a bill (pure). A store's first payment with a plan coupon pays its months at once at the
// lower price and the subscription at the normal price starts after them (SubscriptionCoupon); later, a line's coupon
// gives its share of each charge back (LineCoupon).

/** The plan coupon's terms as they stood at checkout. */
export interface PrepaidTerms {
  code: string
  percentOff: number | null
  amountOffInr: number | null
  plans: string[] | null
  /** The coupon's months (a yearly first period is its year, of which these are cheaper). */
  months: number
  /** The plan the store had then (`plans` is checked against it). */
  planSlug: string | null
}

/** Coupons a billing subscription holds (their ref is its id) and the prepaid first period one of them paid. */
export interface SubscriptionCoupon {
  codes: string[]
  /** A first payment for `first.months` months at once; null when only add-ons' months are free. */
  first: (PrepaidTerms & { periodMonths: number; paise: number; offPaise: number; monthlyPaise: number }) | null
  /** The first period started (once): its payment came, or a free one was authorised. */
  startedAt?: string | null
  paymentId?: string | null
  /** A replacement made during the prepaid months: the period it starts after. */
  prepaid?: (PrepaidTerms & { from: string; until: string }) | null
}

/** A coupon on one line: months given back on its next charges, or a trial it pays. */
export interface LineCoupon {
  code: string
  claimId: string
  index: number
  benefit: CouponBenefit
  /** Months still to give back: monthly one a charge, yearly their share of the year on one charge. */
  monthsLeft: number
  /** Free until then: a charge inside it gives back what falls before this date. */
  freeUntil?: string | null
  /** The hold's ref: used once the first share is booked. */
  ref: string
}

const r = Math.round

/** Calendar months later, in UTC (the 31st becomes the month's last day). */
export function addMonths(at: number, months: number): number {
  const d = new Date(at)
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
  return d.getTime()
}

/** The prepaid first period a subscription is in at `now`: a coupon's months, or a replacement made during them. */
export function prepaidPeriod(s: { coupon?: SubscriptionCoupon | null; startAt: string | null }, now: number): { from: number; until: number; terms: PrepaidTerms } | null {
  const c = s.coupon
  if (c?.first && c.startedAt && s.startAt && Date.parse(s.startAt) > now) return { from: Date.parse(c.startedAt), until: Date.parse(s.startAt), terms: c.first }
  if (c?.prepaid && Date.parse(c.prepaid.until) > now) return { from: Date.parse(c.prepaid.from), until: Date.parse(c.prepaid.until), terms: c.prepaid }
  return null
}

/** Paise of a line's price over a first period of `months` coupon months (yearly: its year), with the plan coupon if any. */
export function periodPaise(o: { interval: BillingInterval; monthlyPaise: number; months: number; terms?: PrepaidTerms | null; planSlug?: string | null }): number {
  const t = o.terms
  const off = t ? planOffPaise({ kind: 'plan', percentOff: t.percentOff, amountOffInr: t.amountOffInr, months: t.months, plans: t.plans }, { slug: o.planSlug ?? t.planSlug ?? '', monthlyPaise: o.monthlyPaise }) : 0
  return firstPeriod({ interval: o.interval, monthlyPaise: o.monthlyPaise, offPaise: off, months: o.months, yearMonths: YEARLY_MULTIPLIER }).paise
}

/**
 * A store's first payment with a plan coupon: the whole bill for the coupon's months (yearly: the year) less the plan's
 * share and add-ons free inside that time. Under ₹1 is free (Razorpay takes no less). The subscription starts after it.
 */
export function firstCouponPayment(o: {
  interval: BillingInterval
  /** Everything on the bill a month, add-ons with a coupon included. */
  monthlyPaise: number
  planOffPaise: number
  months: number
  addons: { monthlyPaise: number; months: number }[]
  now: number
}): { periodMonths: number; paise: number; offPaise: number; startAt: number } {
  const p = firstPeriod({ interval: o.interval, monthlyPaise: o.monthlyPaise, offPaise: o.planOffPaise, months: o.months, yearMonths: YEARLY_MULTIPLIER })
  const full = p.paise + p.offPaise
  const addonOff = o.addons.reduce((n, a) => n + freeInsidePaise(o.interval, a.monthlyPaise, a.months, p.months), 0)
  let paise = Math.max(0, full - p.offPaise - addonOff)
  if (paise < 100) paise = 0
  return { periodMonths: p.months, paise, offPaise: full - paise, startAt: addMonths(o.now, p.months) }
}

/** An add-on's free months inside a first period of `periodMonths`, in paise (yearly: their share of the year). */
function freeInsidePaise(interval: BillingInterval, monthlyPaise: number, months: number, periodMonths: number): number {
  return interval === 'yearly' ? r((monthlyPaise * YEARLY_MULTIPLIER * Math.min(months, 12)) / 12) : monthlyPaise * Math.min(months, periodMonths)
}

/** An add-on's free months left after a first period (monthly: past its months; yearly: past its year). */
export const monthsAfterFirst = (months: number, periodMonths: number) => Math.max(0, months - periodMonths)

/** Paise a month a line's coupon takes off its price: a plan's percent follows the price, `plans` checked now. */
export function lineOffPaise(c: Pick<LineCoupon, 'benefit'>, monthlyPaise: number, planSlug: string | null): number {
  if (c.benefit.kind === 'addon') return Math.max(0, monthlyPaise)
  if (c.benefit.kind === 'plan') return planOffPaise(c.benefit, { slug: planSlug ?? '', monthlyPaise })
  return 0
}

/**
 * What a cycle charge gives back for one line's coupon, and the months that are left. Months: one a monthly charge, a
 * yearly one their share of its year. A free trial gives back what of the charged period falls before its end.
 */
export function couponShare(o: {
  coupon: Pick<LineCoupon, 'monthsLeft' | 'freeUntil'>
  offMonthlyPaise: number
  interval: BillingInterval
  periodStart: number
  periodEnd: number
}): { paise: number; monthsLeft: number } {
  const { coupon: c, offMonthlyPaise: off } = o
  let paise = 0
  let monthsLeft = c.monthsLeft
  const freeUntil = c.freeUntil ? Date.parse(c.freeUntil) : null
  const cycle = o.interval === 'yearly' ? off * YEARLY_MULTIPLIER : off
  if (freeUntil != null && freeUntil > o.periodStart && o.periodEnd > o.periodStart) {
    paise = r((cycle * (Math.min(freeUntil, o.periodEnd) - o.periodStart)) / (o.periodEnd - o.periodStart))
  } else if (monthsLeft > 0) {
    const months = o.interval === 'yearly' ? Math.min(monthsLeft, 12) : 1
    paise = o.interval === 'yearly' ? r((cycle * months) / 12) : cycle
    monthsLeft -= months
  }
  return { paise: Math.max(0, Math.min(paise, cycle)), monthsLeft }
}
