import { describe, it, expect } from 'vitest'
import { TOTAL_SOLD_SQL } from '@/lib/catalog/product-cards'
import { positiveInt, FEATURED_ORDER_SQL, productSortSql, productOrderBy } from '@/lib/catalog/product-sort'
import { shownOffSql, shownPriceSql } from '@/lib/queries/shared'

describe('positiveInt', () => {
  it('parses a positive integer', () => {
    expect(positiveInt('5', 1)).toBe(5)
    expect(positiveInt(42, 1)).toBe(42)
  })
  it('falls back on junk/zero/negative', () => {
    expect(positiveInt('abc', 7)).toBe(7)
    expect(positiveInt('0', 7)).toBe(7)
    expect(positiveInt('-3', 7)).toBe(7)
    expect(positiveInt(null, 7)).toBe(7)
    expect(positiveInt(undefined, 7)).toBe(7)
  })
  it('caps at max', () => {
    expect(positiveInt('1000', 1, 100)).toBe(100)
  })
})

describe('productSortSql', () => {
  it('null for an unknown/absent sort', () => {
    expect(productSortSql({}, true)).toBeNull()
    expect(productSortSql({ sort: 'bogus' }, true)).toBeNull()
  })
  it('name sort respects dir', () => {
    expect(productSortSql({ sort: 'name', dir: 'desc' }, true)).toBe('p.name DESC NULLS LAST')
    expect(productSortSql({ sort: 'name' }, true)).toBe('p.name ASC NULLS LAST') // default asc
  })
  it('sorts by the price the cards say, with GST or without; base_price is its old name', () => {
    expect(productSortSql({ sort: 'base_price' }, true)).toBe(`${shownPriceSql(true)} ASC NULLS LAST`)
    expect(productSortSql({ sort: 'price', dir: 'desc' }, false)).toBe(`${shownPriceSql(false)} DESC NULLS LAST`)
  })
  it('category sort groups by category name then product name', () => {
    expect(productSortSql({ sort: 'category', dir: 'desc' }, true)).toBe('c.name DESC NULLS LAST, p.name ASC')
  })
  it('discount sort defaults desc', () => {
    expect(productSortSql({ sort: 'discount' }, true)).toBe(`${shownOffSql(true)} DESC NULLS LAST`)
  })
  it('stock sort uses the stock rank', () => {
    const sql = productSortSql({ sort: 'stock' }, true)!
    expect(sql).toContain('stock_status')
    expect(sql).toMatch(/DESC NULLS LAST$/)
  })
  it('best sellers go by what sold, then the newest', () => {
    expect(productSortSql({ sort: 'best_sellers' }, true)).toBe(`${TOTAL_SOLD_SQL} DESC, p.created_at DESC`)
  })
  it('order is accepted as an alias of dir', () => {
    expect(productSortSql({ sort: 'name', order: 'desc' }, true)).toBe('p.name DESC NULLS LAST')
  })
})

describe('productOrderBy', () => {
  it('appends p.id ASC to the chosen sort', () => {
    expect(productOrderBy({ sort: 'name' }, { gstEnabled: true })).toBe('p.name ASC NULLS LAST, p.id ASC')
  })
  it('uses the fallback (featured) when no sort', () => {
    expect(productOrderBy({}, { gstEnabled: true })).toBe(`${FEATURED_ORDER_SQL}, p.id ASC`)
  })
  it('honours a custom fallback', () => {
    expect(productOrderBy({}, { gstEnabled: true, fallback: 'x DESC' })).toBe('x DESC, p.id ASC')
  })
})
