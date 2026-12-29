import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { benefitWords, designOffInr, firstPeriod, planOffPaise } from '@controller/lib/platform-coupons/terms'
import { cleanCouponCode, COUPON_CODE, type CouponBenefit, type PlatformCoupon } from '@controller/lib/platform-coupons/types'
import { whyNot, type CouponOwner } from '@controller/lib/platform-coupons/claims'
import portal from '../../../../infra/shared/i18n/messages/en/controller.ecom.json'
import consoleTexts from '../../../../infra/shared/i18n/messages/en/controller.console.json'

const design = (percentOff: number, d: 'ai' | 'theme' | 'any' = 'ai'): CouponBenefit => ({ kind: 'design', design: d, percentOff })
const plan = (o: Partial<Extract<CouponBenefit, { kind: 'plan' }>>): CouponBenefit => ({ kind: 'plan', percentOff: null, amountOffInr: null, months: 1, plans: null, ...o })

describe('what a coupon is worth', () => {
  it('a design: a share of its price, never more than is due, and nothing under a rupee is left', () => {
    expect(designOffInr(design(100), 'ai', { priceInr: 1000, dueInr: 1000 })).toBe(1000)
    expect(designOffInr(design(50), 'ai', { priceInr: 1000, dueInr: 1000 })).toBe(500)
    // The theme's ₹500 paid first counts: half the AI's price off leaves nothing to pay.
    expect(designOffInr(design(50), 'ai', { priceInr: 1000, dueInr: 500 })).toBe(500)
    expect(designOffInr(design(99.95), 'ai', { priceInr: 1000, dueInr: 1000 })).toBe(1000)
    expect(designOffInr(design(100, 'theme'), 'ai', { priceInr: 1000, dueInr: 1000 })).toBe(0)
    expect(designOffInr(design(100, 'any'), 'theme', { priceInr: 500, dueInr: 500 })).toBe(500)
  })

  it('a plan: by percent or by rupees a month, only on its plans, never below nothing', () => {
    const grow = { slug: 'growth', monthlyPaise: 223_500 }
    expect(planOffPaise(plan({ percentOff: 50 }), grow)).toBe(111_750)
    expect(planOffPaise(plan({ amountOffInr: 300 }), grow)).toBe(30_000)
    expect(planOffPaise(plan({ amountOffInr: 9000 }), grow)).toBe(223_500)
    expect(planOffPaise(plan({ percentOff: 50, plans: ['pro'] }), grow)).toBe(0)
    expect(planOffPaise(design(100), grow)).toBe(0)
  })

  it('a first payment takes the coupon’s months at once; a year has its share of them', () => {
    // Half off ₹2,000 for three months, with a ₹100 add-on on the bill at its own price.
    expect(firstPeriod({ interval: 'monthly', monthlyPaise: 210_000, offPaise: 100_000, months: 3, yearMonths: 10 })).toEqual({ months: 3, paise: 330_000, offPaise: 300_000 })
    expect(firstPeriod({ interval: 'monthly', monthlyPaise: 200_000, offPaise: 200_000, months: 2, yearMonths: 10 })).toEqual({ months: 2, paise: 0, offPaise: 400_000 })
    expect(firstPeriod({ interval: 'yearly', monthlyPaise: 200_000, offPaise: 100_000, months: 3, yearMonths: 10 })).toEqual({ months: 12, paise: 1_750_000, offPaise: 250_000 })
    expect(firstPeriod({ interval: 'yearly', monthlyPaise: 200_000, offPaise: 100_000, months: 12, yearMonths: 10 }).paise).toBe(1_000_000)
  })

  it('has words for every benefit in the portal and the console', () => {
    const benefits: CouponBenefit[] = [
      ...(['ai', 'theme', 'any'] as const).flatMap(d => [design(100, d), design(30, d)]),
      plan({ percentOff: 100 }), plan({ percentOff: 30 }), plan({ amountOffInr: 200 }),
      ...(['messaging_addon', 'ad_free', 'showcase_site', 'showcase_multilingual'] as const).map(addon => ({ kind: 'addon' as const, addon, months: 3 })),
      { kind: 'wallet_credit', amountInr: 250 },
    ]
    for (const b of benefits) {
      const { key, values } = benefitWords(b, n => `₹${n}`)
      for (const words of [portal.coupons.gives, consoleTexts.coupons.gives]) {
        const text = key.split('.').reduce<any>((o, k) => o?.[k], words)
        expect(typeof text, key).toBe('string')
        for (const name of Object.keys(values)) expect(text, key).toContain(`{${name}`)
      }
    }
  })
})

describe('who can take it', () => {
  const now = Date.parse('2027-01-10T06:00:00Z')
  const coupon = (o: Partial<PlatformCoupon> = {}): PlatformCoupon => ({
    id: 'c', code: 'START50', name: 'Start', note: null, benefits: [design(100)], status: 'active', startsAt: null, endsAt: null, maxClaims: null, useWithinDays: null,
    audience: 'everyone', region: 'any', emails: null, offered: false, createdAt: '2027-01-01T00:00:00Z', updatedAt: '2027-01-01T00:00:00Z', ...o,
  })
  const owner = (o: Partial<CouponOwner> = {}): CouponOwner => ({ email: 'owner@example.com', india: true, paid: false, store: null, ...o })

  it('says why not, the coupon’s own time first', () => {
    expect(whyNot(coupon(), owner(), 0, now)).toBeNull()
    expect(whyNot(coupon({ status: 'paused' }), owner(), 0, now)).toBe('ended')
    expect(whyNot(coupon({ endsAt: '2027-01-10T05:59:59Z' }), owner(), 0, now)).toBe('ended')
    expect(whyNot(coupon({ startsAt: '2027-01-11T00:00:00Z' }), owner(), 0, now)).toBe('notStarted')
    expect(whyNot(coupon({ emails: ['Owner@Example.com'] }), owner(), 0, now)).toBeNull()
    expect(whyNot(coupon({ emails: ['other@example.com'] }), owner(), 0, now)).toBe('notForYou')
    expect(whyNot(coupon({ region: 'abroad' }), owner(), 0, now)).toBe('region')
    expect(whyNot(coupon({ region: 'abroad' }), owner({ india: false }), 0, now)).toBeNull()
    expect(whyNot(coupon({ audience: 'new' }), owner({ paid: true }), 0, now)).toBe('notNew')
    expect(whyNot(coupon({ maxClaims: 2 }), owner(), 1, now)).toBeNull()
    expect(whyNot(coupon({ maxClaims: 2 }), owner(), 2, now)).toBe('usedUp')
  })

  it('reads a typed code in small letters and with spaces', () => {
    expect(cleanCouponCode(' start 50 ')).toBe('START50')
    for (const ok of ['START50', 'A-1', 'DIWALI-2026']) expect(COUPON_CODE.test(ok), ok).toBe(true)
    for (const no of ['AB', '-START', 'START-', 'STÄRT', 'A'.repeat(33)]) expect(COUPON_CODE.test(no), no).toBe(false)
  })
})
