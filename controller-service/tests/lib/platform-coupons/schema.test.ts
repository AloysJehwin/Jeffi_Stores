import { describe, expect, it } from 'vitest'
import { dearestPlan, mostOffInr, mostOwners, freeAiDesign, type CouponPrices } from '@controller/lib/platform-coupons/cost'
import { CouponInput, asInput, couponProblems, couponState, dayEnd, dayOf, dayStart, makeCode, sameBenefits } from '@controller/lib/platform-coupons/schema'
import { COUPON_CODE, type CouponBenefit, type PlatformCoupon } from '@controller/lib/platform-coupons/types'

const design: CouponBenefit = { kind: 'design', design: 'ai', percentOff: 100 }
const plan = (o: Partial<Extract<CouponBenefit, { kind: 'plan' }>> = {}): CouponBenefit => ({ kind: 'plan', percentOff: 50, amountOffInr: null, months: 3, plans: null, ...o })
const typed = (o: Record<string, unknown> = {}) => ({ code: 'START50', name: 'Launch', benefits: [design], ...o })
const problems = (o: Record<string, unknown>) => {
  const r = CouponInput.safeParse(typed(o))
  return r.success ? {} : couponProblems(r.error)
}

describe('a coupon as staff type it', () => {
  it('puts the code and the addresses right, and fills in what was left out', () => {
    expect(CouponInput.parse(typed({ code: ' start 50 ', name: ' Launch ', note: '  ', emails: [' Asha@Shop.in', 'asha@shop.in'] }))).toEqual({
      code: 'START50', name: 'Launch', note: null, benefits: [design], startsOn: null, endsOn: null, maxClaims: null, useWithinDays: null,
      audience: 'everyone', region: 'any', emails: ['asha@shop.in'], offered: false,
    })
    expect(CouponInput.parse(typed({ emails: [] })).emails).toBeNull()
  })

  it('names what is wrong and where', () => {
    expect(problems({ code: 'A!' })).toEqual({ code: 'code' })
    expect(problems({ name: ' ' })).toEqual({ name: 'name' })
    expect(problems({ benefits: [] })).toEqual({ benefits: 'noBenefit' })
    expect(problems({ benefits: [design, plan(), { kind: 'wallet_credit', amountInr: 5 }, { kind: 'addon', addon: 'ad_free', months: 1 }, { kind: 'addon', addon: 'showcase_site', months: 1 }] })).toEqual({ benefits: 'tooManyBenefits' })
    expect(problems({ benefits: [design, { kind: 'wallet_credit', amountInr: 10_001 }] })).toEqual({ 'benefits.1.amountInr': 'wallet' })
    for (const percentOff of [0, 101, 12.5, NaN]) expect(problems({ benefits: [{ ...design, percentOff }] }), String(percentOff)).toEqual({ 'benefits.0.percentOff': 'percent' })
    expect(problems({ benefits: [plan({ months: 13 })] })).toEqual({ 'benefits.0.months': 'planMonths' })
    expect(problems({ benefits: [{ kind: 'addon', addon: 'ad_free', months: 25 }] })).toEqual({ 'benefits.0.months': 'addonMonths' })
    expect(problems({ benefits: [plan({ plans: [] })] })).toEqual({ 'benefits.0.plans': 'plans' })
    expect(problems({ startsOn: '2027-02-30' })).toEqual({ startsOn: 'day' })
    expect(problems({ maxClaims: 0, useWithinDays: 0 })).toEqual({ maxClaims: 'maxClaims', useWithinDays: 'useWithinDays' })
    expect(problems({ emails: ['asha@shop.in', 'nobody'] })).toEqual({ 'emails.1': 'email' })
    expect(problems({ emails: Array.from({ length: 501 }, (_, i) => `a${i}@shop.in`) })).toEqual({ emails: 'tooManyEmails' })
    expect(problems({ region: 'mars' })).toEqual({ region: 'invalid' })
  })

  it('takes a plan’s discount by percent or in rupees, not both and not neither', () => {
    expect(problems({ benefits: [plan({ percentOff: null, amountOffInr: 300 })] })).toEqual({})
    expect(problems({ benefits: [plan({ amountOffInr: 300 })] })).toEqual({ 'benefits.0.percentOff': 'percentOrRupees' })
    expect(problems({ benefits: [plan({ percentOff: null })] })).toEqual({ 'benefits.0.percentOff': 'percentOrRupees' })
  })

  it('refuses the same thing twice, whatever its size', () => {
    expect(problems({ benefits: [design, { ...design, percentOff: 50 }] })).toEqual({ 'benefits.1': 'sameBenefit' })
    expect(problems({ benefits: [plan({ plans: ['pro', 'grow'] }), plan({ percentOff: 30, plans: ['grow', 'pro', 'pro'] })] })).toEqual({ 'benefits.1': 'sameBenefit' })
    expect(problems({ benefits: [plan({ plans: ['pro'] }), plan({ percentOff: 30, plans: ['starter'] })] })).toEqual({})
    expect(problems({ benefits: [design, { ...design, design: 'theme' }] })).toEqual({})
  })

  it('keeps the days in order; one day alone will do', () => {
    expect(problems({ startsOn: '2027-02-10', endsOn: '2027-02-09' })).toEqual({ endsOn: 'dayOrder' })
    expect(problems({ startsOn: '2027-02-10', endsOn: '2027-02-10' })).toEqual({})
  })
})

describe('its days are Indian days', () => {
  it('begin at midnight in India and last until it is over', () => {
    expect(dayStart('2027-01-10')).toBe('2027-01-09T18:30:00.000Z')
    expect(dayEnd('2027-01-10')).toBe('2027-01-10T18:29:59.999Z')
    expect([dayOf(dayStart('2027-01-10')), dayOf(dayEnd('2027-01-10')), dayOf(null)]).toEqual(['2027-01-10', '2027-01-10', null])
  })
})

const coupon = (o: Partial<PlatformCoupon> = {}): PlatformCoupon => ({
  id: 'c', code: 'START50', name: 'Launch', note: null, benefits: [plan()], status: 'active', startsAt: null, endsAt: null, maxClaims: null, useWithinDays: null,
  audience: 'everyone', region: 'any', emails: null, offered: false, createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z', ...o,
})

describe('a coupon that is there', () => {
  it('says whether owners can take it', () => {
    const now = Date.parse('2027-01-10T06:00:00Z')
    const state = (o: Partial<PlatformCoupon>, taken = 0) => couponState(coupon(o), taken, now)
    expect(state({})).toBe('active')
    expect(state({ startsAt: '2027-01-11T00:00:00Z' })).toBe('notStarted')
    expect(state({ endsAt: '2027-01-10T05:59:59Z' })).toBe('runOut')
    expect(state({ maxClaims: 2 }, 1)).toBe('active')
    expect(state({ maxClaims: 2 }, 2)).toBe('allTaken')
    expect(state({ status: 'paused', endsAt: '2027-01-10T05:59:59Z' })).toBe('paused')
    expect(state({ status: 'ended' }, 2)).toBe('ended')
  })

  it('comes back from the form unchanged', () => {
    const c = coupon({ startsAt: dayStart('2027-01-01'), endsAt: dayEnd('2027-01-31'), maxClaims: 50, useWithinDays: 30, emails: ['asha@shop.in'], offered: true, note: 'For the fair' })
    expect(CouponInput.parse(asInput(c))).toEqual(asInput(c))
    // jsonb hands the keys back in another order.
    expect(sameBenefits([plan()], [Object.fromEntries(Object.entries(plan()).reverse()) as CouponBenefit])).toBe(true)
    expect(sameBenefits([plan()], [plan({ months: 4 })])).toBe(false)
  })
})

describe('a made-up code', () => {
  it('is a valid one without letters that look like digits', () => {
    const codes = Array.from({ length: 200 }, makeCode)
    for (const c of codes) {
      expect(COUPON_CODE.test(c), c).toBe(true)
      expect(c).not.toMatch(/[01OI]/)
    }
    expect(new Set(codes).size).toBe(200)
  })
})

describe('what it can cost', () => {
  const prices: CouponPrices = {
    designInr: { ai: 1000, theme: 500 },
    plans: [{ slug: 'starter', name: 'Starter', monthlyInr: 999, servers: true }, { slug: 'pro', name: 'Pro', monthlyInr: 2499, servers: true }],
    addonInr: { messaging_addon: 199, ad_free: 500, showcase_site: 200, showcase_multilingual: 99 },
  }

  it('is worth most on the dearest thing it fits, over all its months', () => {
    expect(mostOffInr(design, prices)).toBe(1000)
    expect(mostOffInr({ ...design, design: 'theme', percentOff: 50 }, prices)).toBe(250)
    expect(mostOffInr({ ...design, design: 'any' }, prices)).toBe(1000)
    expect(mostOffInr(plan(), prices)).toBe(3748.5)
    expect(mostOffInr(plan({ plans: ['starter'], percentOff: 100, months: 2 }), prices)).toBe(1998)
    expect(mostOffInr(plan({ plans: ['starter'], percentOff: null, amountOffInr: 5000, months: 1 }), prices)).toBe(999)
    expect(mostOffInr({ kind: 'addon', addon: 'messaging_addon', months: 6 }, prices)).toBe(1194)
    expect(mostOffInr({ kind: 'wallet_credit', amountInr: 250 }, prices)).toBe(250)
  })

  it('names the plan it takes the most off, and none when it fits no plan', () => {
    expect(dearestPlan(plan(), prices)?.name).toBe('Pro')
    expect(dearestPlan(plan({ plans: ['starter'] }), prices)?.name).toBe('Starter')
    expect(dearestPlan(plan({ plans: ['gone'] }), prices)).toBeNull()
    expect(mostOffInr(plan({ plans: ['gone'] }), prices)).toBe(0)
  })

  it('counts owners by the limit or the addresses, whichever is less', () => {
    expect(mostOwners({ maxClaims: null, emails: null })).toBeNull()
    expect(mostOwners({ maxClaims: 50, emails: null })).toBe(50)
    expect(mostOwners({ maxClaims: 50, emails: ['a@b.in', 'c@d.in'] })).toBe(2)
    expect(mostOwners({ maxClaims: 1, emails: ['a@b.in', 'c@d.in'] })).toBe(1)
  })

  it('knows a free AI design from a cheaper one or a theme', () => {
    expect(freeAiDesign(design)).toBe(true)
    expect(freeAiDesign({ ...design, design: 'any' })).toBe(true)
    expect(freeAiDesign({ ...design, design: 'theme' })).toBe(false)
    expect(freeAiDesign({ ...design, percentOff: 50 })).toBe(false)
  })
})
