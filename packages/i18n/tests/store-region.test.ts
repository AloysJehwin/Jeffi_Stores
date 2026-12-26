import { describe, it, expect } from 'vitest'
import { INDIA_REGION, defaultsForCountry, parseStoreRegion, priceNote, storeFinancialYear, type StoreRegion } from '../src'

const abroad = (country: string, over: Partial<StoreRegion> = {}): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country), ...over })

describe('priceNote', () => {
  const inPrice = abroad('DE', { taxRegime: 'simple', pricesIncludeTax: true })
  const onTop = abroad('US', { taxRegime: 'simple', pricesIncludeTax: false })
  const untaxed = abroad('DE')

  it('says how the tax is meant, and delivery with it where that is extra', () => {
    expect(priceNote(inPrice)).toBe('included')
    expect(priceNote(inPrice, { delivery: true })).toBe('includedDelivery')
    expect(priceNote(onTop, { onTop: true })).toBe('atCheckout')
    expect(priceNote(onTop, { onTop: true, delivery: true })).toBe('atCheckoutDelivery')
    expect(priceNote(onTop, { delivery: true })).toBeNull()
  })

  it('speaks of delivery alone in a store that charges no tax, and never in India', () => {
    expect(priceNote(untaxed)).toBeNull()
    expect(priceNote(untaxed, { delivery: true })).toBe('delivery')
    for (const india of [INDIA_REGION, undefined]) expect(priceNote(india, { onTop: true, delivery: true })).toBeNull()
  })
})

describe('storeFinancialYear', () => {
  it("labels an Indian store's year as getFinancialYear() does: April, on the server's clock", () => {
    // Local dates, because the Indian label follows the server's clock as @jeffi/gst's does.
    expect(storeFinancialYear(new Date(2026, 11, 24, 12), INDIA_REGION)).toBe('26-27')
    expect(storeFinancialYear(new Date(2027, 2, 31, 23, 59, 59), INDIA_REGION)).toBe('26-27')
    expect(storeFinancialYear(new Date(2027, 3, 1, 0, 0, 0), INDIA_REGION)).toBe('27-28')
    expect(storeFinancialYear(new Date(2000, 0, 15), INDIA_REGION)).toBe('99-00')
    // A start month saved for an Indian store never moves its invoice series.
    expect(storeFinancialYear(new Date(2026, 11, 24, 12), { ...INDIA_REGION, fyStartMonth: 1 })).toBe('26-27')
  })

  it("reads a January year as the calendar year, turning at midnight in the store's zone", () => {
    const de = abroad('DE')
    expect(de.fyStartMonth).toBe(1)
    expect(storeFinancialYear(new Date('2026-12-31T22:59:59Z'), de)).toBe('2026')
    expect(storeFinancialYear(new Date('2026-12-31T23:00:00Z'), de)).toBe('2027')
    expect(storeFinancialYear(new Date('2026-12-31T23:00:00Z'), INDIA_REGION)).toBe('26-27')
  })

  it('starts other years in the month the store set, at its local midnight', () => {
    // London is on summer time from 28 March 2027.
    const gb = abroad('GB')
    expect(gb.fyStartMonth).toBe(4)
    expect(storeFinancialYear(new Date('2027-03-31T22:59:59Z'), gb)).toBe('26-27')
    expect(storeFinancialYear(new Date('2027-03-31T23:00:00Z'), gb)).toBe('27-28')
    // Sydney is ten hours ahead in June.
    const au = abroad('AU')
    expect(au.fyStartMonth).toBe(7)
    expect(storeFinancialYear(new Date('2027-06-30T13:59:59Z'), au)).toBe('26-27')
    expect(storeFinancialYear(new Date('2027-06-30T14:00:00Z'), au)).toBe('27-28')
    // New York is four hours behind on 1 October.
    const us = abroad('US', { fyStartMonth: 10 })
    expect(storeFinancialYear(new Date('2027-10-01T03:59:59Z'), us)).toBe('26-27')
    expect(storeFinancialYear(new Date('2027-10-01T04:00:00Z'), us)).toBe('27-28')
    expect(storeFinancialYear(new Date('2027-10-01T04:00:00Z'), INDIA_REGION)).toBe('27-28')
  })

  it('takes the region as the store saved it', () => {
    const jp = parseStoreRegion({ store_country: 'JP', store_currency: 'JPY', store_time_zone: 'Asia/Tokyo', store_fy_start_month: '4' })
    expect(storeFinancialYear(new Date('2027-03-31T14:59:59Z'), jp)).toBe('26-27')
    expect(storeFinancialYear(new Date('2027-03-31T15:00:00Z'), jp)).toBe('27-28')
    expect(storeFinancialYear(new Date('2027-03-31T15:00:00Z'), parseStoreRegion({}))).toBe(storeFinancialYear(new Date('2027-03-31T15:00:00Z'), INDIA_REGION))
  })
})
