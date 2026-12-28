import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { TRADES } from '@controller/lib/outreach/shops/model'
import { SIGNUP_ALLOWLIST } from '@controller/lib/region/signup-countries'
import { signupRegion } from '@controller/lib/region/tenant-region'
import { previewCatalog, priceOf, productLines } from '@controller/lib/store-preview/catalog'
import { examplesFor } from '@controller/lib/store-preview/examples'

const india = signupRegion({ country: 'IN' })
const germany = signupRegion({ country: 'DE' })
const make = (o: Partial<Parameters<typeof previewCatalog>[0]> = {}) => previewCatalog({ name: 'Made-up Stores', trade: 'books', region: india, ...o })

describe('examples', () => {
  it('fill the shelves of every trade, at home and abroad, with nothing a real shop would have to stand by', () => {
    for (const trade of TRADES)
      for (const abroad of [false, true]) {
        const c = examplesFor(trade, abroad)
        const label = `${trade} ${abroad ? 'abroad' : 'at home'}`
        expect(c.categories.length, label).toBeGreaterThanOrEqual(3)
        expect(c.products.length, label).toBeGreaterThanOrEqual(10)
        expect(new Set(c.products.map(p => p.slug)).size, label).toBe(c.products.length)
        for (const cat of c.categories) expect(c.products.some(p => p.category === cat.slug), `${label} ${cat.slug}`).toBe(true)
        for (const p of c.products) {
          expect(c.categories.some(x => x.slug === p.category), `${label} ${p.name}`).toBe(true)
          expect([p.price > 0, !!p.description, p.mrp ?? null, p.badge ?? null, p.brand ?? null], `${label} ${p.name}`).toEqual([true, true, null, null, null])
          expect(`${p.name} ${p.description}`).not.toMatch(/sample (store|product)|feeding bottle/i)
        }
        expect([c.brands, c.reviews, c.offers]).toEqual([[], [], []])
      }
  })
})

describe('previewCatalog', () => {
  it('shows a shop that sent no products the examples of its trade', () => {
    const { catalog, own } = make({ city: 'Madhuranagar', logo: 'https://dm9rri2wgl1e.cloudfront.net/dev/logo.webp' })
    expect(own).toBe(0)
    expect(catalog.store).toEqual({ name: 'Made-up Stores', address: 'Madhuranagar', logo: 'https://dm9rri2wgl1e.cloudfront.net/dev/logo.webp' })
    expect(catalog.products).toHaveLength(10)
  })

  it('puts its own products first, on their own shelves, and fills up with examples of every shelf', () => {
    const { catalog, own } = make({ products: [{ name: 'School Atlas', price: 350, category: 'Maps' }, { name: 'Blue Ink', price: 80, category: 'pens' }, { name: 'Mystery Box' }] })
    expect(own).toBe(3)
    expect(catalog.products.slice(0, 3).map(p => [p.slug, p.name, p.price, p.category])).toEqual([
      ['school-atlas', 'School Atlas', 350, 'maps'],
      ['blue-ink', 'Blue Ink', 80, 'pens'],
      // No price told: what most of the trade's examples cost.
      ['mystery-box', 'Mystery Box', 599, 'our-products'],
    ])
    expect(catalog.categories.map(c => c.name)).toEqual(['Maps', 'Pens', 'Our products', 'Notebooks & Paper', 'Desk'])
    expect(catalog.products).toHaveLength(12)
  })

  it('shows no examples beside eight products of its own, and at most 24 of them', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Notebook ${i + 1}`, price: 100 + i }))
    expect(make({ products: many(8) }).catalog.products).toHaveLength(8)
    expect(make({ products: many(30) }).own).toBe(24)
  })

  it('gives two products of one name an address each, and a name without Latin letters one too', () => {
    const { catalog } = make({ products: [{ name: 'Pen', price: 10 }, { name: 'Pen', price: 20 }, { name: 'பேனா', price: 30 }] })
    expect(catalog.products.slice(0, 3).map(p => p.slug)).toEqual(['pen', 'pen-2', 'product-3'])
  })

  it("leaves a picture on someone else's server out", () => {
    const pictures = ['https://example.com/a.jpg', 'http://dm9rri2wgl1e.cloudfront.net/a.webp', 'https://dm9rri2wgl1e.cloudfront.net/dev/a.webp']
    const { catalog } = make({ logo: 'https://example.com/logo.png', products: pictures.map((picture, i) => ({ name: `Pen ${i}`, price: 10, picture })) })
    expect(catalog.store.logo).toBeUndefined()
    expect(catalog.products.slice(0, 3).map(p => p.images)).toEqual([[], [], ['https://dm9rri2wgl1e.cloudfront.net/dev/a.webp']])
  })

  it('writes example prices in the currency of every country open for sign-up, and the shop its own as told', () => {
    for (const country of SIGNUP_ALLOWLIST) {
      const region = signupRegion({ country })
      const shown = make({ trade: 'home', region }).catalog.products[0].price
      if (country === 'IN') expect(shown).toBe(1499)
      else expect(shown, country).not.toBe(1499)
    }
    const { catalog } = make({ region: germany, products: [{ name: 'Atlas', price: 24.999 }] })
    expect(catalog.products[0].price).toBe(25)
    expect(catalog.products[1].price).toBeLessThan(25)
  })
})

describe('productLines', () => {
  it('reads a name and a price as people type them', () => {
    const lines: [string, string, number | undefined][] = [
      ['Cotton saree, 899', 'Cotton saree', 899],
      ['Cotton saree,899', 'Cotton saree', 899],
      ['Silk saree - ₹1,25,000', 'Silk saree', 125000],
      ['Sofa: Rs. 15,000/-', 'Sofa', 15000],
      ['Kurti 499.50', 'Kurti', 499.5],
      ['Vase 19,99 €', 'Vase', 19.99],
      ['Chair 1.299,00 EUR', 'Chair', 1299],
      ['Mug USD 12', 'Mug', 12],
      ['Bag – 2 499', 'Bag', 2499],
      ['Shirt\t799', 'Shirt', 799],
      ['Dress XXL 799', 'Dress XXL', 799],
      ['Cotton bibs, pack of 5, 399', 'Cotton bibs, pack of 5', 399],
    ]
    for (const [text, name, price] of lines) expect(productLines(text), text).toEqual([{ name, price }])
  })

  it('takes no size, count or model for a price', () => {
    for (const text of ['Pack of 5', 'T-shirt size 42', 'Rice 5 kgs', 'Tea 100 bags', 'Rice 5kg', 'Silk saree']) expect(productLines(text), text).toEqual([{ name: text }])
  })

  it('skips empty lines', () => expect(productLines('\n Pen, 10 \n\n')).toEqual([{ name: 'Pen', price: 10 }]))
})

describe('priceOf', () => {
  it('tells thousands from decimals', () => {
    expect(['1,299.50', '1.299,50', '1 299', '1,25,000', '19.99', '0', ''].map(priceOf)).toEqual([1299.5, 1299.5, 1299, 125000, 19.99, null, null])
  })
})
