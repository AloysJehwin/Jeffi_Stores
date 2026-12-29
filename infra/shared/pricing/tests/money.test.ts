import { describe, expect, it } from 'vitest'
import { fromMinor, minorUnits, priceChanged, readMoney, sameMoney, toMoney } from '../src/money'

describe('money: an amount with its currency', () => {
  it("rounds to the currency's decimals", () => {
    expect(toMoney(19.999, 'usd')).toEqual({ amount: 20, currency: 'USD' })
    expect(toMoney(1234.4, 'JPY')).toEqual({ amount: 1234, currency: 'JPY' })
    expect(toMoney(1.23456, 'KWD')).toEqual({ amount: 1.235, currency: 'KWD' })
    expect(toMoney(200, 'INR')).toEqual({ amount: 200, currency: 'INR' })
  })

  it('counts in the smallest unit and back', () => {
    expect(minorUnits({ amount: 19.99, currency: 'USD' })).toBe(1999)
    expect(minorUnits({ amount: 1234, currency: 'JPY' })).toBe(1234)
    expect(minorUnits({ amount: 1.235, currency: 'KWD' })).toBe(1235)
    expect(fromMinor(1999, 'usd')).toEqual({ amount: 19.99, currency: 'USD' })
    expect(fromMinor(1234, 'JPY')).toEqual({ amount: 1234, currency: 'JPY' })
  })

  it('compares prices to the smallest unit, never across currencies', () => {
    expect(sameMoney({ amount: 19.99, currency: 'USD' }, { amount: 19.990000001, currency: 'USD' })).toBe(true)
    expect(sameMoney({ amount: 20, currency: 'USD' }, { amount: 20, currency: 'EUR' })).toBe(false)
    expect(sameMoney({ amount: 20, currency: 'USD' }, null)).toBe(false)
  })

  it('reads a price sent back by the browser and refuses what is not one', () => {
    expect(readMoney({ amount: '20', currency: 'inr' })).toEqual({ amount: 20, currency: 'INR' })
    expect(readMoney({ amount: 4.5, currency: 'EUR' })).toEqual({ amount: 4.5, currency: 'EUR' })
    for (const bad of [null, 20, '20', { amount: -1, currency: 'INR' }, { amount: Number.NaN, currency: 'INR' }, { amount: 20 }, { amount: 20, currency: 'IN' }, { amount: '', currency: 'INR' }])
      expect(readMoney(bad)).toBeNull()
  })

  it('asks again when the price shown is no longer the price', () => {
    const now = { amount: 20, currency: 'INR' }
    expect(priceChanged({ amount: 20, currency: 'INR' }, now)).toBe(false)
    expect(priceChanged({ amount: 25, currency: 'INR' }, now)).toBe(true)
    expect(priceChanged({ amount: 20, currency: 'USD' }, now)).toBe(true)
    expect(priceChanged(20, now)).toBe(true)
  })
})
