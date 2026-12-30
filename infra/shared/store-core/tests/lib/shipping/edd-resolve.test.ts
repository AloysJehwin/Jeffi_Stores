import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockGet, mockSet, mockTransit, mockEnabled } = vi.hoisted(() => ({ mockGet: vi.fn(), mockSet: vi.fn(), mockTransit: vi.fn(), mockEnabled: vi.fn() }))
vi.mock('@/lib/shared/redis', () => ({ getRedisClient: () => ({ get: mockGet, set: mockSet }) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/shipping/providers', () => ({
  isProviderId: (v: unknown) => v === 'delhivery' || v === 'shiprocket',
  isCarrierId: (v: unknown) => typeof v === 'string' && /^[a-z][a-z0-9_-]{1,31}$/.test(v),
  getProvider: () => ({ transitDays: mockTransit }),
  enabledProviders: mockEnabled,
}))
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown>, zones: [] as unknown[] }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: async () => store.zones }))

import { carrierTransitDays, resolveCheckoutEddBreakdown, resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { EDD_DEFAULTS, computeEddBreakdown } from '@/lib/shipping/edd'
import { defaultsForCountry } from '@/lib/region/store-region'

const from = new Date('2026-12-01T10:00:00Z')

beforeEach(() => {
  vi.clearAllMocks()
  mockGet.mockResolvedValue(null)
  mockSet.mockResolvedValue('OK')
  mockEnabled.mockResolvedValue([{ id: 'shiprocket' }])
})

describe('carrierTransitDays', () => {
  it('rejects unknown carriers and bad pins without calling the carrier', async () => {
    expect(await carrierTransitDays('Not A Carrier', 't1', '492001', '600001')).toBeNull()
    expect(await carrierTransitDays('shiprocket', 't1', '49', '600001')).toBeNull()
    expect(mockTransit).not.toHaveBeenCalled()
  })

  it('serves a cached lane without asking the carrier', async () => {
    mockGet.mockResolvedValue('4')
    expect(await carrierTransitDays('shiprocket', 't1', '492001', '600001')).toBe(4)
    expect(mockTransit).not.toHaveBeenCalled()
  })

  it('asks the carrier on a miss and caches the answer for 12 hours', async () => {
    mockTransit.mockResolvedValue(3)
    expect(await carrierTransitDays('shiprocket', 't1', '492001', '600001')).toBe(3)
    expect(mockSet).toHaveBeenCalledWith('edd:transit:t1:shiprocket:492001:600001', '3', 'EX', 43200)
  })

  it('does not cache an unknown answer, and gives up on a slow carrier', async () => {
    vi.useFakeTimers()
    mockTransit.mockReturnValue(new Promise(() => {}))
    const p = carrierTransitDays('shiprocket', 't1', '492001', '600001')
    await vi.advanceTimersByTimeAsync(1600)
    expect(await p).toBeNull()
    expect(mockSet).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

describe('resolveCheckoutEddBreakdown', () => {
  const base = { pin: '600001', originPin: '492001', from }

  it('uses the store rules when the source is rules', async () => {
    const b = await resolveCheckoutEddBreakdown({ ...base, settings: EDD_DEFAULTS })
    expect(b.source).toBe('rules')
    expect(b.edd).toBe(computeEddBreakdown({ ...base, settings: EDD_DEFAULTS }).edd)
    expect(mockTransit).not.toHaveBeenCalled()
  })

  it('uses the carrier transit when the source carrier is enabled and answers', async () => {
    mockTransit.mockResolvedValue(2)
    const b = await resolveCheckoutEddBreakdown({ ...base, settings: { ...EDD_DEFAULTS, source: 'shiprocket' } })
    expect(b.source).toBe('shiprocket')
    expect(b.transitDays).toBe(2)
  })

  it('falls back to rules when the carrier is not enabled or cannot answer', async () => {
    mockEnabled.mockResolvedValue([])
    expect((await resolveCheckoutEddBreakdown({ ...base, settings: { ...EDD_DEFAULTS, source: 'shiprocket' } })).source).toBe('rules')
    mockEnabled.mockResolvedValue([{ id: 'shiprocket' }])
    mockTransit.mockResolvedValue(null)
    const b = await resolveCheckoutEddBreakdown({ ...base, settings: { ...EDD_DEFAULTS, source: 'shiprocket' } })
    expect(b.source).toBe('rules')
    expect(b.transitDays).toBe(computeEddBreakdown({ ...base, settings: EDD_DEFAULTS }).transitDays)
  })

  it('resolveCheckoutEdd returns the date string', async () => {
    expect(await resolveCheckoutEdd({ ...base, settings: EDD_DEFAULTS })).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('resolveCheckoutEddBreakdown outside India', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  const zone = (o: Record<string, unknown>) => ({
    id: String(o.name), postcodes: [], sortOrder: 0, baseRate: 5, weightBands: [], freeThreshold: null,
    transitDaysMin: null, transitDaysMax: null, isActive: true, ...o,
  })
  // 23:30 UTC on Tuesday 1 December is already Wednesday 2 December in Berlin.
  const late = new Date('2026-12-01T23:30:00Z')

  beforeEach(() => {
    store.region = GERMANY
    store.zones = [
      zone({ name: 'Germany', countries: ['DE'], transitDaysMin: 1, transitDaysMax: 3 }),
      zone({ name: 'World', countries: ['*'], transitDaysMin: 5, transitDaysMax: 9 }),
    ]
  })
  afterEach(() => {
    store.region = null
    store.zones = []
  })

  it('counts the zone\'s longest transit from the store\'s date, and never asks a carrier', async () => {
    const b = await resolveCheckoutEddBreakdown({ pin: '10115', from: late, settings: { ...EDD_DEFAULTS, source: 'shiprocket' } })
    expect(b.transitDays).toBe(3)
    expect(b.edd).toBe('2026-12-07') // 2 handling + 3 transit from 2 December
    expect(b.source).toBe('rules')
    expect(mockEnabled).not.toHaveBeenCalled()
    expect(mockTransit).not.toHaveBeenCalled()
    // An Indian store keeps the server's calendar: 1 December + 2 handling + 10 metro.
    store.region = null
    const india = await resolveCheckoutEddBreakdown({ pin: '600001', originPin: '492001', from: late, settings: EDD_DEFAULTS })
    expect(india.edd).toBe(computeEddBreakdown({ pin: '600001', originPin: '492001', from: late, settings: EDD_DEFAULTS }).edd)
    expect(india.edd).toBe('2026-12-13')
  })

  it('finds the zone by the address\'s country, and the store\'s own when none is given', async () => {
    expect((await resolveCheckoutEddBreakdown({ pin: '75001', country: 'FR', from: late, settings: EDD_DEFAULTS })).edd).toBe('2026-12-13')
    expect((await resolveCheckoutEddBreakdown({ pin: '75001', from: late, settings: EDD_DEFAULTS })).transitDays).toBe(3)
  })

  it('leaves an Indian store\'s date as it was, whatever country is passed', async () => {
    store.region = null
    const india = { pin: '600001', originPin: '492001', from: late, settings: EDD_DEFAULTS }
    expect(await resolveCheckoutEddBreakdown({ ...india, country: 'IN' })).toEqual(await resolveCheckoutEddBreakdown(india))
    expect(await resolveCheckoutEddBreakdown({ ...india, country: 'FR' })).toEqual(await resolveCheckoutEddBreakdown(india))
  })

  it('skips the store\'s Sundays', async () => {
    store.zones = [zone({ name: 'Germany', countries: ['DE'], transitDaysMin: 1, transitDaysMax: 1 })]
    // 23:30 UTC on Friday 9 October is Saturday in Berlin: one day lands on Sunday, so Monday.
    const settings = { ...EDD_DEFAULTS, handlingDays: 0, skipSundays: true }
    const b = await resolveCheckoutEddBreakdown({ pin: '10115', from: new Date('2026-10-09T23:30:00Z'), settings })
    expect(b.edd).toBe('2026-10-12')
  })

  it('uses the rest-of-country days when no zone takes the address or the zone names none', async () => {
    store.zones = [zone({ name: 'Germany', countries: ['DE'] })]
    expect((await resolveCheckoutEddBreakdown({ pin: '10115', from: late, settings: EDD_DEFAULTS })).transitDays).toBe(EDD_DEFAULTS.restDays)
    expect((await resolveCheckoutEddBreakdown({ pin: '75001', country: 'FR', from: late, settings: EDD_DEFAULTS })).transitDays).toBe(
      EDD_DEFAULTS.restDays
    )
  })
})
