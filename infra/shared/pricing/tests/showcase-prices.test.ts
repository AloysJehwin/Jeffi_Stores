import { describe, expect, it } from 'vitest'
import { SHOWCASE_ITEMS, SHOWCASE_MONTHLY_ITEMS, SHOWCASE_PRICES_INR, bookItem } from '../src/showcase-prices'

describe('the Showcase prices', () => {
  it("has India's prices for every item, in rupees", () => {
    expect(SHOWCASE_PRICES_INR).toEqual({ showcase_site: 200, showcase_multilingual: 99, showcase_redesign: 199, showcase_picture: 20, studio_change: 20 })
    expect(Object.keys(SHOWCASE_PRICES_INR).sort()).toEqual([...SHOWCASE_ITEMS].sort())
    expect(SHOWCASE_MONTHLY_ITEMS.every(i => SHOWCASE_ITEMS.includes(i))).toBe(true)
  })

  it("reads an item from a book with the book's currency", () => {
    const book = {
      currency: 'EUR',
      addons: [{ id: 'showcase_site', month: { net: 3, tax: 0, total: 3 } }],
      units: [{ id: 'showcase_picture', amount: 0.5 }],
    }
    expect(bookItem(book, 'showcase_site')).toEqual({ amount: 3, currency: 'EUR' })
    expect(bookItem(book, 'showcase_picture')).toEqual({ amount: 0.5, currency: 'EUR' })
    expect(bookItem(book, 'studio_change')).toBeNull()
  })
})
