import { describe, expect, it } from 'vitest'
import {
  MixedCurrency, couponFitsCurrency, creditInrFor, debitInrFor, exportValue, inrOfMinor, ledgerFineEnough, moveInrFor, oneCurrency, shownMinor,
  storeTermsOf, type TermsInput, type TermsSet, type WalletRate,
} from '../src/billing-terms'

const US: TermsSet = { id: 's-us-1', country: 'US', currency: 'USD', rate: 0.010695, factor: 1, rateAsOf: '2026-12-28' }
const US2: TermsSet = { ...US, id: 's-us-2', rate: 0.0112, rateAsOf: '2027-02-01' }
const DE: TermsSet = { id: 's-de-1', country: 'DE', currency: 'EUR', rate: 0.0102, factor: 1.2, rateAsOf: '2026-12-28' }
const base: TermsInput = { india: false, switchOn: true, ticked: ['INR', 'USD'], fixed: null, live: US, subscribed: null }

describe('what a store is charged in', () => {
  it('India: rupees, whatever else holds', () => {
    expect(storeTermsOf({ ...base, india: true })).toEqual({ pay: 'india', currency: 'INR', perInr: null, inrRate: 1, set: null, chargeable: true })
  })

  it('switch off: asked, in rupees, exactly as today', () => {
    expect(storeTermsOf({ ...base, switchOn: false })).toMatchObject({ pay: 'ask', currency: 'INR', set: null })
  })

  it('switch on without confirmed prices, or with their currency not ticked: a card in rupees, as today', () => {
    expect(storeTermsOf({ ...base, live: null })).toMatchObject({ pay: 'card', currency: 'INR', set: null, chargeable: true })
    expect(storeTermsOf({ ...base, ticked: ['INR'] })).toMatchObject({ pay: 'card', currency: 'INR', set: null })
    expect(storeTermsOf({ ...base, live: DE })).toMatchObject({ pay: 'card', currency: 'INR' })
  })

  it('switch on, confirmed and ticked: the own currency at the version’s rate', () => {
    const t = storeTermsOf(base)
    expect(t).toMatchObject({ pay: 'card', currency: 'USD', set: US, chargeable: true })
    expect(t.perInr).toBeCloseTo(0.010695, 9)
    expect(t.inrRate).toBeCloseTo(93.5016, 3)
    const de = storeTermsOf({ ...base, ticked: ['INR', 'EUR'], live: DE })
    expect(de.perInr).toBeCloseTo(0.01224, 9)
    expect(de.inrRate).toBeCloseTo(98.0392, 3)
  })

  it('keeps the version fixed for the store over a later one', () => {
    expect(storeTermsOf({ ...base, fixed: US, live: US2 }).set).toBe(US)
    expect(storeTermsOf({ ...base, fixed: US, live: US2, subscribed: 'USD' }).set).toBe(US)
  })

  it('a store paying in rupees keeps rupees after its currency is ticked', () => {
    expect(storeTermsOf({ ...base, subscribed: 'INR' })).toMatchObject({ pay: 'card', currency: 'INR', chargeable: true })
  })

  it('unticked after subscribing: stays in its currency and refuses new charges', () => {
    expect(storeTermsOf({ ...base, ticked: ['INR'], fixed: US, subscribed: 'USD' })).toMatchObject({ currency: 'USD', set: US, chargeable: false })
    // Not subscribed any more: back to a card in rupees.
    expect(storeTermsOf({ ...base, ticked: ['INR'], fixed: US })).toMatchObject({ currency: 'INR', chargeable: true })
    expect(storeTermsOf({ ...base, subscribed: 'EUR' })).toMatchObject({ currency: 'EUR', chargeable: false })
  })
})

describe('one currency per amount', () => {
  it('passes the same currency and refuses another', () => {
    expect(() => oneCurrency('USD', 'usd', 'line')).not.toThrow()
    expect(() => oneCurrency('INR', null, 'line')).not.toThrow()
    expect(() => oneCurrency('USD', 'INR', 'line')).toThrow(MixedCurrency)
    try {
      oneCurrency('USD', 'EUR', 'charge')
    } catch (e) {
      expect(e).toMatchObject({ want: 'USD', got: 'EUR', where: 'charge' })
    }
  })
})

describe('the wallet: rupees inside, the store’s currency outside', () => {
  const usd: WalletRate = { currency: 'USD', perInr: 0.010695 }

  it('a $10 top-up shows as $10.00 and a price of the list takes its exact cents', () => {
    expect(ledgerFineEnough(usd)).toBe(true)
    let inr = 0
    inr += creditInrFor(inr, 1000, usd)
    expect(inr).toBe(935.02)
    expect(shownMinor(inr, usd)).toBe(1000)
    // Forty pictures at 25 cents never drift by a cent.
    for (let i = 1; i <= 39; i++) {
      inr = Math.round((inr - debitInrFor(inr, 25, usd)) * 100) / 100
      expect(shownMinor(inr, usd)).toBe(1000 - 25 * i)
    }
    expect(shownMinor(inr, usd)).toBe(25)
  })

  it('uses priced in rupees (AI at cost) come off at the rate, and the next list price is still exact', () => {
    let inr = inrOfMinor(500, usd)
    inr = Math.round((inr - 3.17) * 100) / 100
    const shown = shownMinor(inr, usd)
    expect(shown).toBe(497)
    inr = Math.round((inr - debitInrFor(inr, 250, usd)) * 100) / 100
    expect(shownMinor(inr, usd)).toBe(247)
  })

  it('a refund in the currency paid puts back the exact cents', () => {
    const inr = inrOfMinor(1234, usd)
    expect(shownMinor(inr + creditInrFor(inr, 66, usd), usd)).toBe(1300)
  })

  it('a move to a later version changes the rupees, never the balance in the own currency', () => {
    const later: WalletRate = { currency: 'USD', perInr: 0.0112 }
    const inr = inrOfMinor(4321, usd)
    const adjust = moveInrFor(inr, usd, later)
    expect(adjust).toBeLessThan(0)
    expect(shownMinor(inr + adjust, later)).toBe(4321)
    expect(() => moveInrFor(inr, usd, { currency: 'EUR', perInr: 0.0102 })).toThrow(MixedCurrency)
  })

  it('works for a currency without cents, and a debt shows as the same amount', () => {
    const yen: WalletRate = { currency: 'JPY', perInr: 1.72 }
    expect(ledgerFineEnough(yen)).toBe(true)
    expect(shownMinor(inrOfMinor(1500, yen), yen)).toBe(1500)
    expect(shownMinor(-inrOfMinor(1000, usd), usd)).toBe(-1000)
  })

  it('refuses a rate the paisa cannot show exactly', () => {
    expect(ledgerFineEnough({ currency: 'IDR', perInr: 190 })).toBe(false)
    expect(ledgerFineEnough({ currency: 'USD', perInr: 0 })).toBe(false)
  })
})

describe('coupons and export invoices', () => {
  it('a rupee amount off fits rupee bills only', () => {
    expect(couponFitsCurrency({ kind: 'plan', percentOff: 50 }, 'USD')).toBe(true)
    expect(couponFitsCurrency({ kind: 'addon' }, 'EUR')).toBe(true)
    expect(couponFitsCurrency({ kind: 'plan', percentOff: null, amountOffInr: 500 }, 'USD')).toBe(false)
    expect(couponFitsCurrency({ kind: 'plan', percentOff: null, amountOffInr: 500 }, 'INR')).toBe(true)
  })

  it('gives the amount and its rupee value at the day’s rate', () => {
    expect(exportValue(2999, 'USD', 93.42)).toEqual({ amount: 29.99, inr: 2801.67 })
    expect(exportValue(1500, 'JPY', 0.58)).toEqual({ amount: 1500, inr: 870 })
  })
})
