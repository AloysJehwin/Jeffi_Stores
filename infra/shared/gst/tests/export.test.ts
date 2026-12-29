import { describe, it, expect } from 'vitest'
import { EXPORT_ENDORSEMENT, EXPORT_PLACE_OF_SUPPLY, calculateGST, exportRate, indiaDay, isExportType, lutHolds, lutRanOut, lutYearOf, lutYearsAround } from '../src/index'

describe('letter of undertaking', () => {
  it('names the financial year of a day, 1 April to 31 March', () => {
    expect(['2026-04-01', '2026-12-26', '2027-03-31', '2027-04-01', '2099-12-31'].map(lutYearOf)).toEqual(['2026-27', '2026-27', '2026-27', '2027-28', '2099-00'])
  })
  it("reads a letter's year on India's day: the new year starts at midnight in India, 18:30 UTC", () => {
    expect(['2027-03-31T18:29:59Z', '2027-03-31T18:30:00Z'].map(t => lutYearOf(indiaDay(new Date(t))))).toEqual(['2026-27', '2027-28'])
  })
  it('can be entered for the last year, this one and the next', () => {
    expect(lutYearsAround('2028-02-29')).toEqual(['2026-27', '2027-28', '2028-29'])
    expect(lutYearsAround('2028-04-01')).toEqual(['2027-28', '2028-29', '2029-30'])
  })
  it('holds with a number, for its own year only', () => {
    const lut = { number: 'AD290326012345X', year: '2026-27' }
    expect(lutHolds(lut, '2026-03-31')).toBe(false)
    expect(lutHolds(lut, '2026-04-01')).toBe(true)
    expect(lutHolds(lut, '2027-03-31')).toBe(true)
    expect(lutHolds(lut, '2027-04-01')).toBe(false)
    expect(lutHolds({ ...lut, number: ' ' }, '2026-12-26')).toBe(false)
    expect(lutHolds({ number: 'AD290326012345X', year: null }, '2026-12-26')).toBe(false)
    expect(lutHolds(null, '2026-12-26')).toBe(false)
  })
  it('has run out once a later year began, not before its own one', () => {
    expect(lutRanOut({ year: '2025-26' }, '2026-03-31')).toBe(false)
    expect(lutRanOut({ year: '2025-26' }, '2026-04-01')).toBe(true)
    expect(lutRanOut({ year: '2027-28' }, '2026-12-26')).toBe(false)
    expect(lutRanOut({ year: '' }, '2026-12-26')).toBe(false)
  })
})

describe('an export', () => {
  it('bears no tax under a letter, else IGST at the rate of the product, inside its price', () => {
    expect(calculateGST(1180, exportRate('lut', 18), true)).toEqual({ taxableAmount: 1180, cgst: 0, sgst: 0, igst: 0, totalTax: 0 })
    expect(calculateGST(1180, exportRate('igst', 18), true)).toEqual({ taxableAmount: 1000, cgst: 0, sgst: 0, igst: 180, totalTax: 180 })
    expect(calculateGST(999, exportRate('igst', 5), true)).toMatchObject({ taxableAmount: 951.43, igst: 47.57 })
  })
  it('says what rule 46 of the CGST Rules wants', () => {
    expect(EXPORT_ENDORSEMENT.igst).toBe('SUPPLY MEANT FOR EXPORT ON PAYMENT OF INTEGRATED TAX')
    expect(EXPORT_ENDORSEMENT.lut).toBe('SUPPLY MEANT FOR EXPORT UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX')
    expect(EXPORT_PLACE_OF_SUPPLY).toBe('96 Other Countries')
    expect(['lut', 'igst', '', null, 'LUT'].map(isExportType)).toEqual([true, true, false, false, false])
  })
})
