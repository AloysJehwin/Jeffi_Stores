import { describe, it, expect, vi, beforeEach } from 'vitest'

const sc = vi.hoisted(() => ({ getSiteControls: vi.fn() }))
vi.mock('../../src/lib/site-controls.js', () => sc)

import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@jeffi/i18n'
import { addressCountry, chargesGst, documentFinancialYear, getStoreRegion, lineGstRate } from '../../src/lib/store-region'

const DE: StoreRegion = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

describe('lineGstRate', () => {
  it('reads a rate of 0 as 0: only a missing rate means 18', () => {
    for (const zero of [0, '0', '0.00']) expect(lineGstRate(zero)).toBe(0)
    for (const missing of [null, undefined, '', ' ']) expect(lineGstRate(missing)).toBe(18)
    expect(lineGstRate('12')).toBe(12)
    expect(lineGstRate(5)).toBe(5)
    expect(lineGstRate('abc')).toBe(18)
    expect(lineGstRate(null, lineGstRate('5'))).toBe(5)
  })
})

describe('chargesGst', () => {
  it('charges GST under Indian GST only', () => {
    expect(chargesGst(INDIA_REGION)).toBe(true)
    expect(chargesGst(DE)).toBe(false)
    expect(chargesGst({ taxRegime: 'simple' })).toBe(false)
  })
})

describe('addressCountry', () => {
  it('names the country in English with its code', () => {
    expect(addressCountry(INDIA_REGION)).toEqual(['India', 'IN'])
    expect(addressCountry(DE)).toEqual(['Germany', 'DE'])
  })
})

describe('documentFinancialYear', () => {
  it('keeps the Indian April series and gives a German store its calendar year', () => {
    const feb = new Date('2027-02-10T12:00:00Z')
    expect(documentFinancialYear(feb, INDIA_REGION)).toBe('26-27')
    expect(documentFinancialYear(feb, DE)).toBe('2027')
  })
})

describe('getStoreRegion', () => {
  beforeEach(() => sc.getSiteControls.mockReset())

  it('reads the region with the settings', async () => {
    sc.getSiteControls.mockResolvedValue({ region: DE })
    expect(await getStoreRegion()).toEqual(DE)
  })

  it('gives India when the settings cannot be read or carry no region', async () => {
    sc.getSiteControls.mockRejectedValueOnce(new Error('db down'))
    expect(await getStoreRegion()).toEqual(INDIA_REGION)
    sc.getSiteControls.mockResolvedValueOnce({})
    expect(await getStoreRegion()).toEqual(INDIA_REGION)
  })
})
