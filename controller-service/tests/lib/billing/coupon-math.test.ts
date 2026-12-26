import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { addMonths, couponShare, firstCouponPayment, lineOffPaise, monthsAfterFirst, periodPaise } from '@controller/lib/billing/coupon-math'
import type { CouponBenefit } from '@controller/lib/platform-coupons/types'

const at = (s: string) => Date.parse(s)
const half: CouponBenefit = { kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null }

describe('coupon months on a bill', () => {
  it('calendar months, the 31st landing on the month’s last day', () => {
    expect(new Date(addMonths(at('2026-01-15T10:00:00Z'), 1)).toISOString()).toBe('2026-02-15T10:00:00.000Z')
    expect(new Date(addMonths(at('2026-01-31T10:00:00Z'), 1)).toISOString()).toBe('2026-02-28T10:00:00.000Z')
    expect(new Date(addMonths(at('2026-11-30T00:00:00Z'), 3)).toISOString()).toBe('2027-02-28T00:00:00.000Z')
    expect(new Date(addMonths(at('2026-03-31T00:00:00Z'), 12)).toISOString()).toBe('2027-03-31T00:00:00.000Z')
  })

  it('a first payment: the bill for the coupon’s months less the plan’s share and add-ons free in them', () => {
    const now = at('2026-01-15T10:00:00Z')
    // Half off a ₹2,235 plan for one month: ₹1,117.50, the plan from 15 Feb.
    expect(firstCouponPayment({ interval: 'monthly', monthlyPaise: 223_500, planOffPaise: 111_750, months: 1, addons: [], now })).toEqual({
      periodMonths: 1,
      paise: 111_750,
      offPaise: 111_750,
      startAt: at('2026-02-15T10:00:00Z'),
    })
    // Three months free with a ₹99 add-on free for two of them: one month of the add-on is paid.
    expect(firstCouponPayment({ interval: 'monthly', monthlyPaise: 233_400, planOffPaise: 223_500, months: 3, addons: [{ monthlyPaise: 9_900, months: 2 }], now }).paise).toBe(9_900)
    // Everything free: nothing to pay, the subscription starts after the months.
    const free = firstCouponPayment({ interval: 'monthly', monthlyPaise: 223_500, planOffPaise: 223_500, months: 2, addons: [], now })
    expect(free).toMatchObject({ paise: 0, offPaise: 447_000, startAt: at('2026-03-15T10:00:00Z') })
    // Under a rupee left is free too.
    expect(firstCouponPayment({ interval: 'monthly', monthlyPaise: 10_050, planOffPaise: 10_000, months: 1, addons: [], now }).paise).toBe(0)
  })

  it('a yearly first payment is its year, the coupon’s share of it off, the subscription a year later', () => {
    const now = at('2026-01-15T10:00:00Z')
    // ₹2,000 a month = ₹20,000 a year; half off for 3 months = ₹2,500 off; a ₹100 add-on free for 6 months = ₹500 off.
    const p = firstCouponPayment({ interval: 'yearly', monthlyPaise: 210_000, planOffPaise: 100_000, months: 3, addons: [{ monthlyPaise: 10_000, months: 6 }], now })
    expect(p).toEqual({ periodMonths: 12, paise: 2_100_000 - 250_000 - 50_000, offPaise: 300_000, startAt: at('2027-01-15T10:00:00Z') })
    expect(monthsAfterFirst(15, p.periodMonths)).toBe(3)
    expect(monthsAfterFirst(2, 3)).toBe(0)
  })

  it('a period’s price follows the plan with the coupon; `plans` decides whether it applies', () => {
    const terms = { code: 'HALF', percentOff: 50, amountOffInr: null, plans: ['growth'], months: 3, planSlug: 'growth' }
    expect(periodPaise({ interval: 'monthly', monthlyPaise: 200_000, months: 3, terms })).toBe(300_000)
    expect(periodPaise({ interval: 'monthly', monthlyPaise: 400_000, months: 3, terms, planSlug: 'pro' })).toBe(1_200_000)
    expect(periodPaise({ interval: 'monthly', monthlyPaise: 9_900, months: 3 })).toBe(29_700)
    expect(periodPaise({ interval: 'yearly', monthlyPaise: 9_900, months: 3 })).toBe(99_000)
  })
})

describe('a line’s coupon on its charges', () => {
  it('a plan’s percent follows its price and its plans; an add-on is free', () => {
    expect(lineOffPaise({ benefit: half }, 223_500, 'growth')).toBe(111_750)
    expect(lineOffPaise({ benefit: { ...half, plans: ['pro'] } }, 223_500, 'growth')).toBe(0)
    expect(lineOffPaise({ benefit: { kind: 'addon', addon: 'ad_free', months: 2 } }, 9_900, null)).toBe(9_900)
  })

  it('monthly: one month a charge; yearly: the share of the year once', () => {
    const p = { periodStart: at('2026-02-15T00:00:00Z'), periodEnd: at('2026-03-15T00:00:00Z') }
    expect(couponShare({ coupon: { monthsLeft: 3 }, offMonthlyPaise: 111_750, interval: 'monthly', ...p })).toEqual({ paise: 111_750, monthsLeft: 2 })
    expect(couponShare({ coupon: { monthsLeft: 0 }, offMonthlyPaise: 111_750, interval: 'monthly', ...p })).toEqual({ paise: 0, monthsLeft: 0 })
    expect(couponShare({ coupon: { monthsLeft: 3 }, offMonthlyPaise: 100_000, interval: 'yearly', ...p })).toEqual({ paise: 250_000, monthsLeft: 0 })
    expect(couponShare({ coupon: { monthsLeft: 15 }, offMonthlyPaise: 100_000, interval: 'yearly', ...p })).toEqual({ paise: 1_000_000, monthsLeft: 3 })
  })

  it('a free trial gives back what of the charged period falls before its end, never more than the charge', () => {
    const p = { periodStart: at('2026-02-01T00:00:00Z'), periodEnd: at('2026-03-01T00:00:00Z') }
    const mid = new Date(at('2026-02-15T00:00:00Z')).toISOString()
    expect(couponShare({ coupon: { monthsLeft: 0, freeUntil: mid }, offMonthlyPaise: 28_000, interval: 'monthly', ...p })).toEqual({ paise: 14_000, monthsLeft: 0 })
    expect(couponShare({ coupon: { monthsLeft: 0, freeUntil: '2026-06-01T00:00:00.000Z' }, offMonthlyPaise: 28_000, interval: 'monthly', ...p }).paise).toBe(28_000)
    expect(couponShare({ coupon: { monthsLeft: 0, freeUntil: '2026-01-01T00:00:00.000Z' }, offMonthlyPaise: 28_000, interval: 'monthly', ...p }).paise).toBe(0)
  })
})
