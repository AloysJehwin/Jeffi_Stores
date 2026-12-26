import { describe, it, expect, vi, beforeEach } from 'vitest'

const sc = vi.hoisted(() => ({ getSiteControls: vi.fn() }))
vi.mock('../../src/lib/site-controls.js', () => sc)
const cp = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@jeffi/tenancy', () => ({ controlPlanePool: () => cp }))

import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@jeffi/i18n'
import {
  addressCountry,
  chargesGst,
  documentFinancialYear,
  getStoreRegion,
  lineGstRate,
  quoteNumberPrefix,
  tenantRegion,
} from '../../src/lib/store-region'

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

describe('quoteNumberPrefix', () => {
  it("takes the month and its year from the store's calendar, not the server's", () => {
    // 20:00 UTC on 31 December: already January in India, still December in Berlin.
    const newYearsEve = new Date('2026-12-31T20:00:00Z')
    expect(quoteNumberPrefix(newYearsEve, INDIA_REGION)).toBe('QT/26-27/JAN/')
    expect(quoteNumberPrefix(newYearsEve, DE)).toBe('QT/2026/DEC/')
    // 1 April 02:00 in India opens the new Indian year.
    const april = new Date('2027-03-31T20:30:00Z')
    expect(quoteNumberPrefix(april, INDIA_REGION)).toBe('QT/27-28/APR/')
    expect(quoteNumberPrefix(april, DE)).toBe('QT/2027/MAR/')
  })
})

describe('tenantRegion', () => {
  beforeEach(() => cp.query.mockReset())

  it("reads a public API caller's region from its tenants row, India's when there is none", async () => {
    cp.query.mockResolvedValueOnce({
      rows: [{ country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }],
    })
    expect(await tenantRegion('t-de')).toEqual(DE)
    expect(cp.query).toHaveBeenCalledWith(expect.stringContaining('FROM tenants WHERE id = $1'), ['t-de'])

    cp.query.mockResolvedValueOnce({
      rows: [{ country: 'IN', currency: 'INR', time_zone: 'Asia/Kolkata', tax_regime: 'in_gst', fy_start_month: 4 }],
    })
    expect(await tenantRegion('t-in')).toEqual(INDIA_REGION)
    cp.query.mockResolvedValueOnce({ rows: [] })
    expect(await tenantRegion('t-none')).toEqual(INDIA_REGION)
  })

  it('gives India when the control plane cannot be read', async () => {
    cp.query.mockRejectedValueOnce(new Error('control plane down'))
    expect(await tenantRegion('t-1')).toEqual(INDIA_REGION)
  })

  it("numbers the caller's documents in its own year", async () => {
    cp.query.mockResolvedValueOnce({
      rows: [{ country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }],
    })
    const feb = new Date('2027-02-10T12:00:00Z')
    expect(documentFinancialYear(feb, await tenantRegion('t-de-fy'))).toBe('2027')
    expect(documentFinancialYear(feb, INDIA_REGION)).toBe('26-27')
  })

  it('keeps a read region a minute, and retries one it could not read', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
      const row = { country: 'DE', currency: 'EUR', time_zone: 'Europe/Berlin', tax_regime: 'none', fy_start_month: 1 }
      cp.query.mockResolvedValue({ rows: [row] })
      expect(await tenantRegion('t-kept')).toEqual(DE)
      expect(await tenantRegion('t-kept')).toEqual(DE)
      expect(cp.query).toHaveBeenCalledTimes(1)
      vi.setSystemTime(new Date('2026-12-24T10:01:01Z'))
      expect(await tenantRegion('t-kept')).toEqual(DE)
      expect(cp.query).toHaveBeenCalledTimes(2)

      cp.query.mockReset().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ rows: [row] })
      expect(await tenantRegion('t-retry')).toEqual(INDIA_REGION)
      expect(await tenantRegion('t-retry')).toEqual(DE)
    } finally {
      vi.useRealTimers()
    }
  })
})
