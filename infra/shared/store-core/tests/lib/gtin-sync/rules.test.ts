import { describe, it, expect } from 'vitest'
import { gtinPrefix, hitHasPart, normPart, readItem, sameGtin, searchWords, skuPart, tokenScore } from '@/lib/gtin-sync/rules'

describe('gtin-sync rules', () => {
  it('normalises part numbers', () => expect(normPart(' gsr 120-li/a.b ')).toBe('GSR120LIAB'))
  it('takes the prefix from the 13-digit form', () => {
    expect(gtinPrefix('4006381333931')).toBe('4006381')
    expect(gtinPrefix('036000291452')).toBe('0036000')
    expect(gtinPrefix('4006381333930')).toBeNull()
  })
  it('compares a UPC with its EAN form', () => expect(sameGtin('036000291452', '0036000291452')).toBe(true))
  it('derives a part number from the SKU', () => {
    expect(skuPart('TAP-1415')).toBe('1415')
    expect(skuPart('TAP-1415-V')).toBe('1415')
    expect(skuPart('1415')).toBeNull()
  })
  it('keeps the query short and drops parentheses', () => {
    const q = searchWords('Taparia', 'Taparia Ring Spanner (Pack of 2) 12 mm Chrome Plated Steel Heavy Duty Long', 'Red')
    expect(q.split(' ').length).toBeLessThanOrEqual(8)
    expect(q).not.toContain('(')
  })
  it('scores token overlap', () => expect(tokenScore('Bosch drill 10mm', 'Bosch Drill 10mm Pro')).toBeGreaterThan(60))
  it('reads an Amazon item, EAN with a valid check digit only', () => {
    const h = readItem({
      asin: 'B0X',
      summaries: [{ itemName: 'Thing', brand: 'Bosch' }],
      attributes: { part_number: [{ value: 'GSR-120' }] },
      identifiers: [{ identifiers: [{ identifierType: 'EAN', identifier: '4006381333931' }, { identifierType: 'EAN', identifier: '1234567890123' }] }],
    })!
    expect(h.ean).toBe('4006381333931')
    expect(hitHasPart(h, 'gsr 120')).toBe(true)
  })
})
