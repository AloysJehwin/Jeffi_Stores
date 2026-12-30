// @vitest-environment node
// The store's region: India unless the store set a valid one, value by value, and the defaults a new store starts from.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryMany: vi.fn(), tenant: vi.fn(), headers: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenant: m.tenant }))
vi.mock('next/headers', () => ({ headers: m.headers }))
// Stubbed in its own module, where the parser in @jeffi/i18n reads it.
vi.mock('../../../../i18n/src/countries', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../../i18n/src/countries')>()
  return { ...actual, countryInfo: vi.fn(actual.countryInfo) }
})

import { countryInfo } from '@jeffi/i18n'
import {
  INDIA_REGION, REGION_KEYS, defaultsForCountry, getStoreRegion, invalidateStoreRegionCache, parseStoreRegion,
} from '@/lib/region'

const INDIA = { country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', taxRegime: 'in_gst', fyStartMonth: 4, isIndia: true }
const INDIA_DEFAULTS = { currency: 'INR', timeZone: 'Asia/Kolkata', taxRegime: 'in_gst', fyStartMonth: 4 }

type Field = keyof typeof REGION_KEYS
const region = (values: Partial<Record<Field, string | null>>) =>
  parseStoreRegion(Object.fromEntries(Object.entries(values).map(([field, value]) => [REGION_KEYS[field as Field], value])))

describe('parseStoreRegion', () => {
  it('reads India when nothing is set', () => {
    expect(INDIA_REGION).toEqual(INDIA)
    expect(parseStoreRegion({})).toEqual(INDIA)
    expect(region({ country: null, currency: null, timeZone: null, taxRegime: null, fyStartMonth: null })).toEqual(INDIA)
  })

  it('takes a valid region trimmed and upper-cased', () => {
    expect(region({ country: ' de ', currency: 'eur', timeZone: ' Europe/Berlin ', taxRegime: 'simple', fyStartMonth: '1' }))
      .toEqual({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false, pricesIncludeTax: true })
  })

  it('says whether prices hold the tax only for a store that charges its own', () => {
    expect(region({ country: 'DE' })).not.toHaveProperty('pricesIncludeTax')
    expect(INDIA_REGION).not.toHaveProperty('pricesIncludeTax')
    const simple = (country: string, pricesIncludeTax?: string) => region({ country, taxRegime: 'simple', pricesIncludeTax }).pricesIncludeTax
    expect([simple('DE'), simple('US'), simple('CA')]).toEqual([true, false, false])
    expect([simple('DE', 'false'), simple('US', 'true')]).toEqual([false, true])
  })

  it("spells a zone as the country's table does, whatever case it was stored in", () => {
    expect(region({ timeZone: 'ASIA/KOLKATA' }).timeZone).toBe('Asia/Kolkata')
    expect(region({ country: 'DE', timeZone: 'europe/berlin' }).timeZone).toBe('Europe/Berlin')
    expect(region({ country: 'DE', timeZone: 'UTC' }).timeZone).toBe('UTC')
  })

  it('falls back value by value on garbage', () => {
    expect(region({ country: 'XX', currency: 'KWD', timeZone: 'Mars/Olympus', taxRegime: 'vat', fyStartMonth: '13' })).toEqual(INDIA)
    expect(region({ country: 'US', currency: 'usd', timeZone: '../../etc/passwd', fyStartMonth: '4.5' }))
      .toEqual({ country: 'US', currency: 'USD', timeZone: 'Asia/Kolkata', taxRegime: 'none', fyStartMonth: 4, isIndia: false })
    expect(region({ currency: 'ZZZ', timeZone: 'Asia/Kolkata; DROP' })).toEqual(INDIA)
  })

  it('reads a month from 1 to 12 and nothing else', () => {
    for (const bad of ['0', '13', '-1', '4.5', '1e1', 'abc', '', ' ']) expect(region({ fyStartMonth: bad }).fyStartMonth).toBe(4)
    expect(region({ fyStartMonth: '04' }).fyStartMonth).toBe(4)
    expect(region({ fyStartMonth: '7' }).fyStartMonth).toBe(7)
    expect(region({ fyStartMonth: ' 12 ' }).fyStartMonth).toBe(12)
  })

  it('applies Indian GST in India only', () => {
    expect(region({ country: 'IN' }).taxRegime).toBe('in_gst')
    expect(region({ country: 'IN', taxRegime: 'none' }).taxRegime).toBe('none')
    expect(region({ country: 'IN', taxRegime: 'simple' }).taxRegime).toBe('simple')
    expect(region({ country: 'IN', taxRegime: 'bogus' }).taxRegime).toBe('in_gst')
    expect(region({ country: 'DE' }).taxRegime).toBe('none')
    expect(region({ country: 'DE', taxRegime: 'in_gst' }).taxRegime).toBe('none')
    expect(region({ country: 'DE', taxRegime: 'simple' }).taxRegime).toBe('simple')
  })

  it('hands out frozen regions', () => {
    expect(Object.isFrozen(INDIA_REGION)).toBe(true)
    expect(Object.isFrozen(region({ country: 'DE' }))).toBe(true)
  })
})

describe('defaultsForCountry', () => {
  it('starts India, and any country it does not know, as India', () => {
    for (const code of ['IN', ' in ', 'XX', '']) expect(defaultsForCountry(code)).toEqual(INDIA_DEFAULTS)
  })

  it("elsewhere takes the country's currency, first zone and year, with no tax regime", () => {
    expect(defaultsForCountry('DE')).toEqual({ currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1 })
    expect(defaultsForCountry('gb')).toEqual({ currency: 'GBP', timeZone: 'Europe/London', taxRegime: 'none', fyStartMonth: 4 })
    expect(defaultsForCountry('AU')).toEqual({ currency: 'AUD', timeZone: 'Australia/Sydney', taxRegime: 'none', fyStartMonth: 7 })
    expect(defaultsForCountry('US')).toEqual({ currency: 'USD', timeZone: 'America/New_York', taxRegime: 'none', fyStartMonth: 1 })
  })

  it('starts the three-decimal dinar countries in USD', () => {
    for (const code of ['BH', 'IQ', 'JO', 'KW', 'LY', 'OM', 'TN']) expect(defaultsForCountry(code).currency).toBe('USD')
    expect(defaultsForCountry('KW')).toEqual({ currency: 'USD', timeZone: 'Asia/Kuwait', taxRegime: 'none', fyStartMonth: 1 })
  })

  it('still gives a usable default when a row has no usable zone or month', () => {
    vi.mocked(countryInfo).mockReturnValueOnce({
      code: 'ZZ', english: 'Nowhere', currency: 'ZZZ', timeZones: ['Nowhere/Void'], callingCode: '0', eu: false, fyStartMonth: 13,
    })
    expect(defaultsForCountry('ZZ')).toEqual({ currency: 'USD', timeZone: 'UTC', taxRegime: 'none', fyStartMonth: 1 })
  })
})

describe('getStoreRegion', () => {
  beforeEach(() => {
    invalidateStoreRegionCache()
    vi.clearAllMocks()
    m.tenant.mockReturnValue({ tenantId: 't1' })
    m.headers.mockResolvedValue(new Headers())
    m.queryMany.mockResolvedValue([])
  })

  it('reads the five keys once per tenant and keeps them for 30 s', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      m.queryMany.mockResolvedValue([{ key: 'store_country', value: 'DE' }, { key: 'store_currency', value: 'EUR' }])
      expect(await getStoreRegion()).toMatchObject({ country: 'DE', currency: 'EUR', isIndia: false })
      expect(m.queryMany).toHaveBeenCalledWith(expect.stringContaining('site_settings'), [Object.values(REGION_KEYS)])
      await getStoreRegion()
      expect(m.queryMany).toHaveBeenCalledTimes(1)
      now.mockReturnValue(31_001)
      await getStoreRegion()
      expect(m.queryMany).toHaveBeenCalledTimes(2)
    } finally {
      now.mockRestore()
    }
  })

  it('keeps tenants apart and reads again once invalidated', async () => {
    m.queryMany.mockResolvedValueOnce([{ key: 'store_country', value: 'DE' }])
    expect((await getStoreRegion()).country).toBe('DE')
    m.tenant.mockReturnValue({ tenantId: 't2' })
    expect(await getStoreRegion()).toEqual(INDIA)
    m.tenant.mockReturnValue({ tenantId: 't1' })
    expect((await getStoreRegion()).country).toBe('DE')
    expect(m.queryMany).toHaveBeenCalledTimes(2)
    invalidateStoreRegionCache()
    expect(await getStoreRegion()).toEqual(INDIA)
    expect(m.queryMany).toHaveBeenCalledTimes(3)
  })

  it("off a tenant, keys by the request's store", async () => {
    m.tenant.mockReturnValue(null)
    m.headers.mockResolvedValue(new Headers({ 'x-tenant-slug': 'acme' }))
    m.queryMany.mockResolvedValueOnce([{ key: 'store_country', value: 'GB' }])
    expect((await getStoreRegion()).country).toBe('GB')
    m.headers.mockResolvedValue(new Headers({ 'x-tenant-slug': 'other' }))
    expect((await getStoreRegion()).country).toBe('IN')
    m.headers.mockRejectedValue(new Error('outside a request'))
    expect((await getStoreRegion()).country).toBe('IN')
    expect(m.queryMany).toHaveBeenCalledTimes(3)
  })

  it('answers India when the read fails, and does not keep that answer', async () => {
    m.queryMany.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([{ key: 'store_country', value: 'DE' }])
    expect(await getStoreRegion()).toBe(INDIA_REGION)
    expect((await getStoreRegion()).country).toBe('DE')
  })

  it('keeps the last region known when a later read fails, and tries again on the next call', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      m.queryMany.mockResolvedValue([{ key: 'store_country', value: 'DE' }, { key: 'store_currency', value: 'EUR' }])
      await getStoreRegion()
      now.mockReturnValue(31_001)
      m.queryMany.mockRejectedValueOnce(new Error('down'))
      expect(await getStoreRegion()).toMatchObject({ country: 'DE', currency: 'EUR' })
      await getStoreRegion()
      expect(m.queryMany).toHaveBeenCalledTimes(3)
    } finally {
      now.mockRestore()
    }
  })
})
