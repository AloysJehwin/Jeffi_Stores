import { describe, it, expect } from 'vitest'
import {
  FEED_SERVICE,
  INDIA_FEED,
  INDIA_PLAN,
  feedAmount,
  feedPrice,
  feedShipping,
  feedTarget,
  homeZone,
  unitGrams,
  type FeedPlan,
} from '@/lib/merchant/feed-target'
import type { ShippingZone } from '@/lib/shipping/zones'

const zone = (over: Partial<ShippingZone>): ShippingZone => ({
  id: over.id ?? 'z',
  name: over.name ?? 'Zone',
  countries: [],
  postcodes: [],
  sortOrder: 0,
  baseRate: 0,
  weightBands: [],
  freeThreshold: null,
  transitDaysMin: null,
  transitDaysMax: null,
  isActive: true,
  ...over,
})

const GERMANY = feedTarget({ country: 'DE', currency: 'EUR' })
const plan = (home: ShippingZone | null, defaultGrams = 500): FeedPlan => ({ target: GERMANY, abroad: { zone: home, defaultGrams } })

describe('feedTarget', () => {
  it('is India by default, with the feed label Indian items have always had', () => {
    expect(feedTarget()).toEqual({ country: 'IN', currency: 'INR', feedLabel: 'IN' })
    expect(INDIA_FEED).toEqual({ country: 'IN', currency: 'INR', feedLabel: 'IN' })
    expect(INDIA_PLAN).toEqual({ target: INDIA_FEED, abroad: null })
  })

  it("takes the store's country and currency, upper-cased", () => {
    expect(feedTarget({ country: 'de', currency: 'eur' })).toEqual({ country: 'DE', currency: 'EUR', feedLabel: 'DE' })
    expect(feedTarget({ country: '', currency: '' })).toEqual(INDIA_FEED)
  })
})

describe('feed prices', () => {
  it('writes Indian prices exactly as before', () => {
    expect(feedAmount(60, 'INR')).toBe('60.00 INR')
    expect(feedAmount(1299.5, 'INR')).toBe('1299.50 INR')
    expect(feedPrice(249, 'INR')).toEqual({ amountMicros: '249000000', currencyCode: 'INR' })
  })

  it('writes other currencies at their own minor units', () => {
    expect(feedAmount(12.5, 'EUR')).toBe('12.50 EUR')
    expect(feedAmount(1500.4, 'JPY')).toBe('1500 JPY')
    expect(feedPrice(19.99, 'EUR')).toEqual({ amountMicros: '19990000', currencyCode: 'EUR' })
    expect(feedPrice(1500.6, 'JPY')).toEqual({ amountMicros: '1501000000', currencyCode: 'JPY' })
  })
})

describe('homeZone', () => {
  it('is the first active zone by sort order that takes the country', () => {
    const eu = zone({ id: 'eu', countries: ['FR', 'DE'], sortOrder: 2 })
    const home = zone({ id: 'home', countries: ['DE'], sortOrder: 1 })
    const off = zone({ id: 'off', countries: ['DE'], sortOrder: 0, isActive: false })
    expect(homeZone([eu, home, off], 'de')?.id).toBe('home')
  })

  it('counts a zone for every other country', () => {
    expect(homeZone([zone({ id: 'uk', countries: ['GB'] }), zone({ id: 'rest', countries: ['*'], sortOrder: 5 })], 'DE')?.id).toBe('rest')
  })

  it('is none when no zone takes the country, or the first that does is limited to some postcodes', () => {
    expect(homeZone([zone({ countries: ['FR'] })], 'DE')).toBeNull()
    const islands = zone({ id: 'islands', countries: ['DE'], postcodes: ['18565'], sortOrder: 0 })
    const mainland = zone({ id: 'mainland', countries: ['DE'], sortOrder: 1 })
    expect(homeZone([islands, mainland], 'DE')).toBeNull()
  })
})

describe('unitGrams', () => {
  it('weighs a variant by its own weight, then its product, then 500 g, as checkout does', () => {
    expect(unitGrams({ product: { weight_grams: 900 }, variant: { weight_grams: '250' } }, 700)).toBe(250)
    expect(unitGrams({ product: { weight_grams: 900 }, variant: { weight_grams: null } }, 700)).toBe(900)
    expect(unitGrams({ product: {}, variant: {} }, 700)).toBe(500)
  })

  it("uses the store's default weight for a missing, zero or unreadable one", () => {
    expect(unitGrams({ product: { weight_grams: 1200 } }, 700)).toBe(1200)
    expect(unitGrams({ product: {} }, 700)).toBe(700)
    expect(unitGrams({ product: { weight_grams: 0 } }, 700)).toBe(700)
    expect(unitGrams({ product: { weight_grams: 'n/a' } }, 700)).toBe(700)
    expect(unitGrams({ product: { weight_grams: 900 }, variant: { weight_grams: 0 } }, 700)).toBe(700)
  })
})

describe('feedShipping', () => {
  const banded = zone({
    countries: ['DE'],
    baseRate: 9,
    weightBands: [
      { upToKg: 1, price: 4.9 },
      { upToKg: 5, price: 7.456 },
    ],
    freeThreshold: 50,
  })

  it('adds no line for India, or when no zone prices the whole country', () => {
    expect(feedShipping(INDIA_PLAN, { product: { weight_grams: 300 }, price: 100 })).toBeNull()
    expect(feedShipping(plan(null), { product: { weight_grams: 300 }, price: 20 })).toBeNull()
  })

  it("prices one unit by the zone's weight bands, in the store's currency", () => {
    expect(feedShipping(plan(banded), { product: { weight_grams: 800 }, price: 20 })).toEqual({ country: 'DE', service: FEED_SERVICE, price: 4.9 })
    expect(feedShipping(plan(banded), { product: { weight_grams: 3000 }, price: 20 })?.price).toBe(7.46)
    expect(feedShipping(plan(zone({ countries: ['DE'], baseRate: 5.5 })), { product: {}, price: 20 })?.price).toBe(5.5)
  })

  it('is free at or over the free delivery threshold', () => {
    expect(feedShipping(plan(banded), { product: { weight_grams: 800 }, price: 50 })).toEqual({ country: 'DE', service: FEED_SERVICE, price: 0 })
  })

  it('weighs a box sold whole as all its pieces', () => {
    expect(feedShipping(plan(banded), { product: { weight_grams: 300, weighs: 10 }, price: 20 })?.price).toBe(7.46)
    expect(feedShipping(plan(banded), { product: { weight_grams: 300, weighs: 10 }, variant: { weight_grams: 200, weighs: 4 }, price: 20 })?.price).toBe(4.9)
  })

  it('is none for a unit heavier than the heaviest band, which checkout refuses', () => {
    expect(feedShipping(plan(banded), { product: { weight_grams: 6000 }, price: 80 })).toBeNull()
  })

  it("weighs an unweighed simple product at the store's default", () => {
    expect(feedShipping(plan(banded, 2000), { product: { weight_grams: null }, price: 20 })?.price).toBe(7.46)
  })
})
