import { describe, it, expect } from 'vitest'
import {
  CONDITION_FIELDS,
  PRODUCT_PICKS,
  compileScenarioSpec,
  defaultCondition,
  describeScenarioSpec,
  normalizeScenarioSpec,
  onStoreClock,
} from '@/lib/campaigns/scenario-builder'
import { validateScenarioSql } from '@/lib/campaigns/sql-safety'

const ID = '11111111-2222-3333-4444-555555555555'
const filled = (field: (typeof CONDITION_FIELDS)[number]['field']) => {
  const c: any = defaultCondition(field)
  if ('ids' in c) Object.assign(c, { ids: [ID], names: ['Drills'] })
  if (field === 'location') Object.assign(c, { states: ['Tamil Nadu'], city: "O'Valley", pincodePrefix: '600' })
  if (field === 'cart') Object.assign(c, { minValue: 500, minItems: 2, categoryIds: [ID] })
  if (field === 'wishlist') Object.assign(c, { priceDropPct: 10, backInStock: true, minItems: 2 })
  if (field === 'email_activity') Object.assign(c, { kinds: ['winback_90'], channel: 'email' })
  return c
}
const one = (c: unknown) => compileScenarioSpec({ groups: [{ match: 'all', conditions: [c] }], products: null })

describe('scenario-builder', () => {
  it.each(CONDITION_FIELDS.map(f => f.field))('%s compiles, plain and negated, to SQL the validator accepts', field => {
    for (const negate of [false, true]) {
      const r = one({ ...filled(field), negate })
      expect(r.incomplete).toBe(0)
      expect(validateScenarioSql(r.sql, 'audience')).toMatchObject({ ok: true })
    }
  })

  it.each(PRODUCT_PICKS)('product pick %s compiles to a valid product query', pick => {
    const r = compileScenarioSpec({ groups: [], products: { pick, ids: [ID], categoryIds: [ID], brandIds: [ID], minPrice: 100, maxPrice: 900, inStockOnly: true, limit: 6 } })
    expect(validateScenarioSql(r.productSql!, 'products')).toMatchObject({ ok: true })
  })

  it('joins groups with AND and an any-group with OR, and wraps negation so NULL counts as false', () => {
    const r = compileScenarioSpec({
      groups: [
        { match: 'any', conditions: [filled('signed_up'), { ...filled('last_login'), negate: true }] },
        { match: 'all', conditions: [filled('order_count')] },
      ],
    })
    expect(r.sql).toMatch(/\n    OR NOT COALESCE\(\(u\.last_login < NOW\(\) - INTERVAL '60 days'\), FALSE\)/)
    expect(r.sql).toMatch(/AND COALESCE\(\(\(SELECT COUNT\(\*\) FROM orders o/)
    expect(r.conditionCount).toBe(3)
    expect(validateScenarioSql(r.sql, 'audience')).toMatchObject({ ok: true })
  })

  it('drops unknown fields, bad IDs and out-of-range numbers; quotes text', () => {
    const spec = normalizeScenarioSpec({
      groups: [{ conditions: [
        { field: 'order_count', num: { op: 'gte', n: -5 }, within: 'x' },
        { field: 'drop_table' },
        { field: 'bought_brand', ids: ["1'; DROP TABLE users; --", ID] },
        { field: 'location', city: "St. John's; DELETE" },
      ] }],
      products: { pick: 'nope', limit: 99 },
    })
    const [count, brand, location] = spec.groups[0].conditions as any[]
    expect(spec.groups[0].conditions).toHaveLength(3)
    expect(count).toMatchObject({ num: { op: 'gte', n: 0 } })
    expect(count.within).toBeUndefined()
    expect(brand.ids).toEqual([ID])
    expect(location.city).toBe("St. John's DELETE")
    expect(spec.products).toMatchObject({ pick: 'featured', limit: 8 })
    expect(compileScenarioSpec(spec).sql).toContain("'st. john''s delete'")
  })

  it('leaves out a rule with nothing picked and counts it as incomplete', () => {
    const r = one(defaultCondition('bought_category'))
    expect(r.incomplete).toBe(1)
    expect(r.conditionCount).toBe(0)
  })

  it('describes the audience and products in plain English', () => {
    expect(describeScenarioSpec({
      groups: [{ match: 'all', conditions: [filled('total_spent'), { ...filled('bought_category'), negate: true, within: 90 }] }],
      products: { pick: 'bestsellers', limit: 4, bestsellerDays: 14 },
    })).toBe('Customers who spent at least ₹5,000 and not (bought from Drills in the last 90 days). The email shows 4 bestsellers of the last 14 days.')
    expect(describeScenarioSpec({})).toBe('Every customer who accepts marketing.')
  })

  it('words amounts in the currency of a store abroad', () => {
    const spent = { groups: [{ match: 'all', conditions: [filled('total_spent')] }] }
    expect(describeScenarioSpec(spent, 'EUR')).toContain('spent at least €5,000.00')
    expect(compileScenarioSpec(spent, 'EUR').summary).toContain('spent at least €5,000.00')
    expect(compileScenarioSpec(spent).summary).toContain('spent at least ₹5,000')
  })

  it('matches the start of a postcode with letters, however it is spaced', () => {
    const r = one({ field: 'location', postcodePrefix: "sw1a 1'; --" })
    expect(r.sql).toContain(`regexp_replace(upper(a.postal_code), '[^A-Z0-9]', '', 'g') LIKE 'SW1A1%'`)
    expect(validateScenarioSql(r.sql, 'audience')).toMatchObject({ ok: true })
    expect(r.summary).toBe('Customers who have an address in postcode SW1A1….')
  })

  it('runs saved SQL on the clock of a store abroad', () => {
    const sql = "SELECT u.id FROM users u WHERE to_char(NOW() AT TIME ZONE 'Asia/Kolkata', 'MM-DD') = '01-01'"
    expect(onStoreClock(sql, 'Asia/Kolkata')).toBe(sql)
    expect(onStoreClock(sql, 'Europe/Berlin')).toBe(sql.replace("'Asia/Kolkata'", "'Europe/Berlin'"))
    expect(onStoreClock(sql, "x'; DROP TABLE users; --")).toBe(sql)
  })
})
