import { describe, it, expect } from 'vitest'
import { SEED_CATALOGS, SEED_PROFILES, catalogFor } from '@controller/lib/provisioning/seed-catalog'
import { sampleInCurrency, samplePrice } from '@controller/lib/provisioning/sample-prices'
import { SELLING_CATEGORIES } from '@controller/lib/catalog/compliance'
import { SIGNUP_ALLOWLIST, signupCurrency } from '@controller/lib/region/signup-countries'

// The onboarding wizard's category list (the Store step reads it from lib/catalog/compliance.ts).
const ONBOARDING_CATEGORIES = [
  'Electronics & Gadgets',
  'Fashion & Apparel',
  'Home & Kitchen',
  'Health & Beauty',
  'Books & Stationery',
  'Sports & Fitness',
  'Toys & Games',
  'Industrial & B2B',
  'Food & Groceries',
  'Jewellery & Watches',
  'Pet Supplies',
  'Automotive',
  'Agriculture & Gardening',
  'Other',
]

describe('samplePrice', () => {
  it('keeps the rupee price in India and writes a shop price in the store\'s own currency', () => {
    expect(samplePrice(2499, 'INR')).toBe(2499)
    expect([2499, 199, 5999].map(p => samplePrice(p, 'EUR'))).toEqual([26.99, 1.99, 65.99])
    expect([2499, 199].map(p => samplePrice(p, 'JPY'))).toEqual([4500, 360])
    expect(samplePrice(2499, 'HUF')).toBe(10000)
  })

  it('has a price for every country open for sign-up, and none for a currency it does not know', () => {
    for (const c of SIGNUP_ALLOWLIST) expect(samplePrice(999, signupCurrency(c)!), c).toBeGreaterThan(0)
    expect(samplePrice(999, 'XPF')).toBeNull()
  })
})

describe('sampleInCurrency', () => {
  const catalog = { store: { name: 'S', tagline: '' }, categories: [], brands: [], products: [{ price: 2499, mrp: 2999 }] } as never
  it('shows a design\'s sample shop in the store\'s currency, without list prices abroad', () => {
    expect(sampleInCurrency(catalog, 'EUR').products[0]).toMatchObject({ price: 26.99, mrp: null })
    expect(sampleInCurrency(catalog, 'INR')).toBe(catalog)
    expect(sampleInCurrency(catalog, 'XPF')).toBe(catalog)
  })
})

describe('seed catalogues', () => {
  it('keeps every onboarding category label as it was (they key the catalogues and KYC)', () => {
    expect([...SELLING_CATEGORIES].sort()).toEqual([...ONBOARDING_CATEGORIES].sort())
  })

  it('covers every onboarding category', () => {
    for (const c of ONBOARDING_CATEGORIES) {
      expect(SEED_PROFILES, `missing catalogue for ${c}`).toContain(c)
    }
  })

  it('gives each catalogue exactly 10 products and 2 hero slides', () => {
    for (const [name, cat] of Object.entries(SEED_CATALOGS)) {
      expect(cat.items, `${name} products`).toHaveLength(10)
      expect(cat.hero, `${name} hero`).toHaveLength(2)
    }
  })

  it('has unique product names within each catalogue (slug/sku are derived)', () => {
    for (const [name, cat] of Object.entries(SEED_CATALOGS)) {
      const names = cat.items.map(i => i.name)
      expect(new Set(names).size, `${name} has duplicate product names`).toBe(names.length)
    }
  })

  it('uses positive prices and non-empty copy throughout', () => {
    for (const [name, cat] of Object.entries(SEED_CATALOGS)) {
      expect(cat.category, name).toBeTruthy()
      expect(cat.categorySlug).toMatch(/^[a-z0-9-]+$/)
      for (const i of cat.items) {
        expect(i.price, `${name}/${i.name}`).toBeGreaterThan(0)
        expect(i.blurb.length, `${name}/${i.name}`).toBeGreaterThan(10)
      }
      for (const h of cat.hero) {
        expect(h.title).toBeTruthy()
        expect(h.cta).toBeTruthy()
      }
    }
  })

  it('contains no emoji anywhere', () => {
    const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u
    const blob = JSON.stringify(SEED_CATALOGS)
    expect(emoji.test(blob)).toBe(false)
  })

  it('falls back to the generic catalogue for an unknown category', () => {
    expect(catalogFor('Nonexistent Category')).toBe(SEED_CATALOGS.Other)
    expect(catalogFor('Electronics & Gadgets').categorySlug).toBe('electronics')
  })

  it('gives a store abroad the same number of goods at the same prices, none of them known in India only', () => {
    for (const profile of SEED_PROFILES) {
      const [home, abroad] = [catalogFor(profile), catalogFor(profile, true)]
      expect(abroad.items.map(i => i.price)).toEqual(home.items.map(i => i.price))
      expect(new Set(abroad.items.map(i => i.name)).size).toBe(abroad.items.length)
      expect(JSON.stringify(abroad)).not.toMatch(/\bISI\b|\batta\b|chakki|jhumka|kundan|saree|kurta|ayurved|puja/i)
    }
    expect(JSON.stringify(SEED_PROFILES.map(p => catalogFor(p)))).toMatch(/ISI-marked/)
  })
})
