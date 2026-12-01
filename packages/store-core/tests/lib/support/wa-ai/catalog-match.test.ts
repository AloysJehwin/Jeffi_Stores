import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))
vi.mock('@/lib/shared/rag', () => ({ findSimilarProductIds: vi.fn() }))
vi.mock('@/lib/catalog/search', () => ({ buildProductSearchClause: vi.fn() }))
vi.mock('@/lib/shared/customer-links', () => ({ customerBaseUrl: vi.fn() }))

import { extractSpecs, specFit, scoreCandidate, nameOverlap, isInStock } from '@/lib/support/wa-ai/catalog-match'

describe('extractSpecs', () => {
  it('normalises weights', () => {
    expect(extractSpecs('hammer 110 g')).toEqual([{ dim: 'mass', value: 110 }])
    expect(extractSpecs('110gm, 220 gms and 0.5 kg')).toEqual([
      { dim: 'mass', value: 110 },
      { dim: 'mass', value: 220 },
      { dim: 'mass', value: 500 },
    ])
    expect(extractSpecs('2 kilo nails')).toEqual([{ dim: 'mass', value: 2000 }])
  })

  it('normalises lengths and volumes', () => {
    expect(extractSpecs('13 mm drill')).toEqual([{ dim: 'length', value: 13 }])
    expect(extractSpecs('2 inch screw')[0].value).toBeCloseTo(50.8)
    expect(extractSpecs('1/2" pipe')[0].value).toBeCloseTo(12.7)
    expect(extractSpecs('5 ltr paint')).toEqual([{ dim: 'volume', value: 5000 }])
    expect(extractSpecs('250 ml')).toEqual([{ dim: 'volume', value: 250 }])
  })

  it('reads counts and ignores plain words', () => {
    expect(extractSpecs('12 pcs')).toEqual([{ dim: 'count', value: 12 }])
    expect(extractSpecs('a dozen')).toEqual([])
    expect(extractSpecs('1 dozen')).toEqual([{ dim: 'count', value: 12 }])
    expect(extractSpecs('grand 5 stars')).toEqual([])
  })
})

describe('specFit', () => {
  it('is null when nothing numeric was asked', () => {
    expect(specFit([], extractSpecs('110 g'))).toBeNull()
  })

  it('prefers the matching value, then a silent candidate, then a different value', () => {
    const wanted = extractSpecs('110 g')
    const exact = specFit(wanted, extractSpecs('Hammer 110 g'))!
    const silent = specFit(wanted, extractSpecs('Hammer'))!
    const wrong = specFit(wanted, extractSpecs('Hammer 220 g'))!
    expect(exact).toBe(1)
    expect(exact).toBeGreaterThan(silent)
    expect(silent).toBeGreaterThan(wrong)
  })

  it('compares across units', () => {
    expect(specFit(extractSpecs('1 kg'), extractSpecs('1000 g pack'))).toBe(1)
  })
})

describe('scoreCandidate', () => {
  it('"hammer 110 g" prefers the 110 g variant over the 220 g one', () => {
    const wanted = extractSpecs('hammer 110 g')
    const overlap = nameOverlap('hammer 110 g', 'Claw Hammer 110 g')
    const s110 = scoreCandidate({ rank: 0, overlap, fit: specFit(wanted, extractSpecs('Claw Hammer 110 g')) })
    const s220 = scoreCandidate({ rank: 0, overlap: nameOverlap('hammer 110 g', 'Claw Hammer 220 g'), fit: specFit(wanted, extractSpecs('Claw Hammer 220 g')) })
    expect(s110).toBeGreaterThan(s220)
    expect(s110).toBeGreaterThanOrEqual(0.8)
    expect(s220).toBeLessThan(0.8)
  })

  it('ranks by semantic order when no numbers were asked, and stays within 0..1', () => {
    const a = scoreCandidate({ rank: 0, overlap: 1, fit: null })
    const b = scoreCandidate({ rank: 3, overlap: 1, fit: null })
    expect(a).toBeGreaterThan(b)
    expect(a).toBeLessThanOrEqual(1)
    expect(scoreCandidate({ rank: 20, overlap: 0, fit: 0 })).toBeGreaterThanOrEqual(0)
  })
})

describe('nameOverlap / isInStock', () => {
  it('matches plural and singular', () => {
    expect(nameOverlap('hammers', 'Claw Hammer')).toBe(1)
    expect(nameOverlap('hammer', 'Screwdriver Set')).toBe(0)
  })

  it('reads stock', () => {
    expect(isInStock({ stockStatus: 'In Stock', stockQty: 4 })).toBe(true)
    expect(isInStock({ stockStatus: 'In Stock', stockQty: 0 })).toBe(false)
    expect(isInStock({ stockStatus: 'Out of Stock', stockQty: null })).toBe(false)
  })
})
