import { describe, it, expect, vi, afterEach } from 'vitest'
import { createFormatters } from '@jeffi/i18n'
import { INDIA_REGION, parseStoreRegion } from '@/lib/region/store-region'

const { getStoreRegion, box } = vi.hoisted(() => ({ getStoreRegion: vi.fn(), box: { current: null as unknown } }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion }))
// React's per-request cache only works inside a server render: here one box stands for the page being drawn.
vi.mock('@/lib/shared/request-box', () => ({ requestBox: () => () => box }))

import { getAppRegion, getStoreFormatters, previewRegion, regionFormatters } from '@/lib/i18n/store-formatters'

const US = parseStoreRegion({ store_country: 'US', store_currency: 'USD', store_time_zone: 'America/New_York' })
// 10:30 in New York, 21:00 in India.
const AFTERNOON = '2026-03-05T15:30:00Z'
// Still the 5th in New York, already the 6th in India.
const LATE = '2026-03-06T02:00:00Z'
// Intl may put a narrow no-break space before am/pm.
const text = (s: string) => s.replace(/\s+/g, ' ')

afterEach(() => {
  vi.unstubAllEnvs()
  box.current = null
})

describe('getStoreFormatters', () => {
  it('formats an Indian store exactly as the default formatters do', async () => {
    getStoreRegion.mockResolvedValue(INDIA_REGION)
    const store = await getStoreFormatters('en')
    const before = createFormatters('en')
    for (const amount of [0, 1234.5, 99999.99]) expect(store.money(amount)).toBe(before.money(amount))
    expect(store.money(1234.5)).toBe('₹1,234.50')
    expect(store.number(1234567)).toBe('12,34,567')
    expect(store.dateTime(LATE)).toBe(before.dateTime(LATE))
    expect(text(store.time(AFTERNOON))).toBe('9:00 pm')
  })

  it('formats a US store in dollars and New York time', async () => {
    getStoreRegion.mockResolvedValue(US)
    const store = await getStoreFormatters('en')
    expect(store.money(1234.5)).toBe('$1,234.50')
    expect(store.number(1234567)).toBe('1,234,567')
    expect(text(store.time(AFTERNOON))).toBe('10:30 AM')
    expect(store.date(LATE)).toBe('Mar 05, 2026')
  })

  it("writes the English of the store's country", async () => {
    getStoreRegion.mockResolvedValue(parseStoreRegion({ store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }))
    expect((await getStoreFormatters('en')).dateTime(AFTERNOON)).toBe('05 Mar 2026, 16:30')
  })

  it('takes the request language when none is given', async () => {
    getStoreRegion.mockResolvedValue(US)
    expect((await getStoreFormatters()).money(5)).toBe('$5.00')
  })

  it('keeps the platform apps on India whatever the store region says', async () => {
    getStoreRegion.mockResolvedValue(US)
    for (const app of ['controller', 'showcase']) {
      vi.stubEnv('JEFFI_APP', app)
      expect(await getAppRegion()).toBe(INDIA_REGION)
      expect((await getStoreFormatters('en')).money(1234.5)).toBe('₹1,234.50')
    }
    expect(getStoreRegion).not.toHaveBeenCalled()
  })

  it('draws the platform preview of a store in the region that store will have', async () => {
    vi.stubEnv('JEFFI_APP', 'controller')
    previewRegion(US)
    expect(await getAppRegion()).toBe(US)
    expect((await getStoreFormatters('en')).money(1234.5)).toBe('$1,234.50')
  })

  it('reads the store region in the store apps', async () => {
    getStoreRegion.mockResolvedValue(US)
    for (const app of ['storefront', 'admin', 'business'] as const) expect(await getAppRegion(app)).toBe(US)
  })
})

describe('regionFormatters', () => {
  it('reads India without a region, and follows the currency digits with one', () => {
    expect(regionFormatters('en').money(10)).toBe('₹10.00')
    expect(regionFormatters('en', null).money(10)).toBe('₹10.00')
    expect(regionFormatters('en', { currency: 'JPY', timeZone: 'Asia/Tokyo' }).money(1234.5)).toBe('¥1,235')
  })
})
