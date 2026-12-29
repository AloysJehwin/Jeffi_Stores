import { describe, expect, it } from 'vitest'
import { priceOf, priceSum, priceTimes, readPrice, rupeePrice, sentPrice, withPrice, type ShownPrice } from '@controller/app/(ecom)/ecom/_ui/shown-price'
import { visitorCountry } from '@controller/app/(ecom)/ecom/_visitor/country'
import { changePrice, chargedText, sentChange, type ChangeAllowance } from '@controller/app/(ecom)/ecom/onboard/_studio/change-price'

// A Showcase price in the browser: as the server wrote it, worked out in its own currency, sent back as it was shown.

const inr = (amount: number): ShownPrice => ({ amount, currency: 'INR', text: `₹${amount}` })
const usd = (amount: number, text: string): ShownPrice => ({ amount, currency: 'USD', text })
const allowance = (more: Partial<ChangeAllowance> = {}) => ({ correctionPriceInr: 20, ...more }) as ChangeAllowance

describe('a price that is shown', () => {
  it('is in rupees until an answer names it with its currency', () => {
    expect(priceOf({ priceInr: 200 })).toEqual(inr(200))
    expect(priceOf({ priceInr: 200, price: null })).toEqual(inr(200))
    expect(priceOf({ priceInr: 200, price: usd(3, '$3') })).toEqual(usd(3, '$3'))
    expect(rupeePrice(1180.5).text).toBe('₹1,180.50')
  })

  it("takes the page's price, unless it brings its own", () => {
    expect(withPrice({ priceInr: 200 }, usd(3, '$3')).price).toEqual(usd(3, '$3'))
    expect(withPrice({ priceInr: 200, price: inr(200) }, usd(3, '$3')).price).toEqual(inr(200))
    expect(withPrice({ priceInr: 200 }, undefined)).toEqual({ priceInr: 200 })
  })

  it("is read from an answer in its currency and the reader's language, else in rupees", () => {
    expect(readPrice({ priceInr: 20, price: usd(0.3, '$0.30') }, 'en')).toEqual(usd(0.3, '$0.30'))
    expect(readPrice({ price: { amount: 0.3, currency: 'usd' } }, 'en')).toEqual(usd(0.3, '$0.30'))
    expect(readPrice({ price: { amount: 0.3, currency: 'EUR' } }, 'de')?.text.replace(/\s/g, ' ')).toBe('0,30 €')
    expect(readPrice({ priceInr: 20 }, 'de')).toEqual(inr(20))
    for (const none of [null, undefined, 'nothing', {}, { priceInr: '20' }, { price: { amount: -1, currency: 'USD' } }]) expect(readPrice(none, 'en')).toBeNull()
  })

  it('goes back as it was shown: rupees as ever, another currency never as rupees', () => {
    expect(sentPrice({ priceInr: 20 })).toStrictEqual({ priceInr: 20 })
    expect(sentPrice({ priceInr: 20, price: inr(20) })).toStrictEqual({ priceInr: 20, price: { amount: 20, currency: 'INR' } })
    expect(sentPrice({ priceInr: 20, price: usd(0.3, '$0.30') })).toStrictEqual({ price: { amount: 0.3, currency: 'USD' } })
  })

  it('is worked out in its own currency, and two currencies are never added up', () => {
    expect(priceTimes(rupeePrice(20), 5, 'en')).toEqual(inr(100))
    expect(priceTimes(usd(0.1, '$0.10'), 3, 'en')).toEqual(usd(0.3, '$0.30'))
    expect(priceSum(inr(200), inr(99), 'en')).toBe('₹299')
    expect(priceSum(usd(3, '$3'), usd(1.5, '$1.50'), 'en')).toBe('$4.50')
    expect(priceSum(usd(3, '$3'), inr(99), 'en')).toBe('$3 + ₹99')
  })
})

describe('what an AI change costs', () => {
  it('is the allowance’s price, in rupees until it names another currency', () => {
    expect(changePrice(allowance()).text).toBe('₹20')
    expect(sentChange(allowance())).toStrictEqual({ priceInr: 20 })
    const own = allowance({ correctionPrice: usd(0.3, '$0.30') })
    expect(changePrice(own).text).toBe('$0.30')
    expect(sentChange(own)).toStrictEqual({ price: { amount: 0.3, currency: 'USD' } })
  })

  it('is said once it was charged, and not for a free change', () => {
    expect(chargedText({ chargedInr: 100 }, 'en')).toBe('₹100')
    expect(chargedText({ chargedInr: 100, charged: inr(100) }, 'en')).toBe('₹100')
    expect(chargedText({ charged: usd(1.5, '$1.50') }, 'en')).toBe('$1.50')
    for (const free of [{}, { chargedInr: 0 }, { charged: usd(0, '$0') }, { chargedInr: 0, charged: inr(0) }]) expect(chargedText(free, 'en')).toBeNull()
  })
})

describe('the country a visitor’s prices are for', () => {
  it('is the one asked for once sign-ups from abroad are open to it, else India', () => {
    expect(visitorCountry('de', true)).toBe('DE')
    expect(visitorCountry('DE', false)).toBe('IN')
    for (const other of [undefined, null, '', 'BR', 'XX', ['DE', 'FR']]) expect(visitorCountry(other, true)).toBe('IN')
  })
})
