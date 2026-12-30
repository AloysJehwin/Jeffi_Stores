import { describe, expect, it } from 'vitest'
import {
  BILLED_CURRENCIES, PROPOSAL_RATES_AS_OF, PROPOSED_SETS, SHOWCASE_ITEMS, SHOWCASE_PRICES_INR, SHOWCASE_PRICE_STEPS, localMonthly, localUnit, minorDigits,
  normalPrice, ownItemPrice, ownPlanPrice, perInr, proposedItemPrices, proposedSet, providerFor, rateProblem, roundUpToStep, ruleProblem, type CountryPriceRule,
} from '../src/index'

const US: CountryPriceRule = { country: 'US', currency: 'USD', rate: 0.010695, rateAsOf: '2026-12-28', factor: 1.1, rounding: 'whole', planPrices: {} }

describe('normalPrice', () => {
  it('rounds up to a whole price, never down', () => {
    expect([18.73, 19, 19.0000001, 0.4].map(v => normalPrice(v, 'whole'))).toEqual([19, 19, 19, 1])
  })

  it('ends in 9 from ten up, and keeps small prices whole', () => {
    expect([23.1, 19, 10, 101, 9.2].map(v => normalPrice(v, 'nine'))).toEqual([29, 19, 19, 109, 10])
  })

  it('keeps the cents when asked, and gives nothing for nothing', () => {
    expect([normalPrice(18.731, 'cents'), normalPrice(18.73, 'cents'), normalPrice(18.2, 'cents', 0), normalPrice(0, 'whole'), normalPrice(-3, 'nine')]).toEqual([18.74, 18.73, 19, 0, 0])
  })
})

describe('country prices', () => {
  it("convert a rupee price at the day's rate times the factor", () => {
    expect(perInr(US)).toBeCloseTo(0.0117645, 9)
    expect(localMonthly(US, 3076.95)).toBe(37)
    expect(localMonthly({ ...US, currency: 'JPY', rate: 1.68, rounding: 'cents' }, 1000)).toBe(1848)
    expect(minorDigits('JPY')).toBe(0)
  })

  it('price a use to the cent, at least one', () => {
    expect([localUnit(US, 120), localUnit(US, 0.05), localUnit(US, 0)]).toEqual([1.41, 0.01, 0])
  })

  it('take a plan price set by hand over the computed one', () => {
    const rule = { ...US, planPrices: { growth: { small: 39, medium: 0 } } }
    expect([ownPlanPrice(rule, 'growth', 'small'), ownPlanPrice(rule, 'growth', 'medium'), ownPlanPrice(rule, 'pro', 'medium')]).toEqual([39, null, null])
  })

  it('take an item price set by hand, and only a real one', () => {
    const rule = { ...US, itemPrices: { showcase_site: 3, showcase_picture: 0 } }
    expect([ownItemPrice(rule, 'showcase_site'), ownItemPrice(rule, 'showcase_picture'), ownItemPrice(US, 'showcase_site')]).toEqual([3, null, null])
  })

  it('refuse a set that is not sound', () => {
    expect(ruleProblem(US, '2026-12-29')).toBeNull()
    expect(ruleProblem({ ...US, currency: 'INR' }, '2026-12-29')).toBe('currency')
    expect(ruleProblem({ ...US, rateAsOf: '2026-12-30' }, '2026-12-29')).toBe('rateAsOf')
    expect(ruleProblem({ ...US, rate: 0 }, '2026-12-29')).toBe('rate')
    expect(ruleProblem({ ...US, factor: 6 }, '2026-12-29')).toBe('factor')
    expect(ruleProblem({ ...US, rounding: 'tens' as never }, '2026-12-29')).toBe('rounding')
    expect(ruleProblem({ ...US, planPrices: { growth: { small: -1 } } }, '2026-12-29')).toBe('planPrice')
    expect(ruleProblem({ ...US, planPrices: { growth: { small: 49.995 } } }, '2026-12-29')).toBe('planPrice')
    expect(ruleProblem({ ...US, itemPrices: { showcase_site: 3, studio_change: 0.25 } }, '2026-12-29')).toBeNull()
    expect(ruleProblem({ ...US, itemPrices: { showcase_site: 0 } }, '2026-12-29')).toBe('itemPrice')
    expect(ruleProblem({ ...US, itemPrices: { sms: 1 } }, '2026-12-29')).toBe('itemPrice')
    expect(ruleProblem({ ...US, currency: 'JPY', rate: 1.68, itemPrices: { showcase_picture: 36.5 } }, '2026-12-29')).toBe('itemPrice')
    expect(ruleProblem({ ...US, currency: 'KWD', rate: 0.0034, itemPrices: { showcase_picture: 0.075 } }, '2026-12-29')).toBeNull()
  })
})

describe('a rate checked against the last one', () => {
  it('takes a rate within a quarter of it, and anything when there is nothing to check against', () => {
    expect(rateProblem(0.0107, 0.0107)).toBeNull()
    expect(rateProblem(0.0107 * 1.25, 0.0107)).toBeNull()
    expect(rateProblem(0.0107 * 0.75, 0.0107)).toBeNull()
    expect(rateProblem(0.0107, null)).toBeNull()
    expect(rateProblem(0.0107, 0)).toBeNull()
    expect(rateProblem(0, 0.0107)).toBeNull()
  })

  it('refuses one more than a quarter off, and says when it stands the wrong way round', () => {
    expect(rateProblem(0.0107 * 1.3, 0.0107)).toBe('rateOff')
    expect(rateProblem(0.0107 / 2, 0.0107)).toBe('rateOff')
    // Rupees per dollar typed where dollars per rupee belong.
    expect(rateProblem(93.5, 0.0107)).toBe('rateInverted')
    expect(rateProblem(1 / 0.0107, 0.0107)).toBe('rateInverted')
    expect(rateProblem(9.35, 0.0107)).toBe('rateOff')
  })
})

describe('who charges which currency', () => {
  it('Razorpay takes the fourteen currencies by card; PayPal and Stripe have no account for our bills', () => {
    expect(['USD', 'AED', 'MYR', 'EUR'].map(c => providerFor(c)?.id)).toEqual(['razorpay', 'razorpay', 'razorpay', 'razorpay'])
    expect(providerFor('JPY')).toBeNull()
  })

  it('bills in rupees only until the subscriptions charge in other currencies', () => {
    expect(BILLED_CURRENCIES).toEqual(['INR'])
  })
})

describe('the proposal', () => {
  it('covers the fourteen countries with sound sets and one euro price', () => {
    expect(PROPOSED_SETS.map(p => p.country).sort()).toEqual(['AE', 'AU', 'CA', 'DE', 'ES', 'FR', 'GB', 'IE', 'IT', 'MY', 'NL', 'NZ', 'SG', 'US'])
    for (const p of PROPOSED_SETS) expect(ruleProblem({ ...p, rateAsOf: PROPOSAL_RATES_AS_OF, planPrices: {} }, '2026-12-29')).toBeNull()
    const euro = PROPOSED_SETS.filter(p => p.currency === 'EUR')
    expect(new Set(euro.map(p => perInr(p))).size).toBe(1)
    expect(proposedSet('US')).toMatchObject({ currency: 'USD', factor: 1, rounding: 'whole' })
    expect(proposedSet('IN')).toBeNull()
  })

  it('rounds up a step, unless barely over one', () => {
    expect([roundUpToStep(2.139, 1), roundUpToStep(2.0034, 1), roundUpToStep(0.8284, 1), roundUpToStep(0.2139, 0.05), roundUpToStep(0.20034, 0.05), roundUpToStep(0, 1)]).toEqual([3, 2, 1, 0.25, 0.2, 0])
  })

  it('gives every country a fixed, round price for each Showcase item, never much below the conversion', () => {
    expect(proposedSet('US')!.itemPrices).toEqual({ showcase_site: 3, showcase_multilingual: 2, showcase_redesign: 3, showcase_picture: 0.25, studio_change: 0.25 })
    expect(proposedSet('DE')!.itemPrices).toEqual({ showcase_site: 2, showcase_multilingual: 1, showcase_redesign: 2, showcase_picture: 0.2, studio_change: 0.2 })
    for (const p of PROPOSED_SETS) {
      expect(ruleProblem({ ...p, rateAsOf: PROPOSAL_RATES_AS_OF, planPrices: {} }, '2026-12-29')).toBeNull()
      for (const id of SHOWCASE_ITEMS) {
        const plain = SHOWCASE_PRICES_INR[id] * perInr(p)
        const own = p.itemPrices[id]
        expect(own).toBeGreaterThanOrEqual(plain * 0.99)
        expect(own).toBeLessThan(plain + SHOWCASE_PRICE_STEPS[id])
        expect(Math.abs(own / SHOWCASE_PRICE_STEPS[id] - Math.round(own / SHOWCASE_PRICE_STEPS[id]))).toBeLessThan(1e-9)
      }
    }
    expect(proposedItemPrices({ currency: 'JPY', rate: 1.68, factor: 1 }).showcase_picture).toBe(34)
  })
})
