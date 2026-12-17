import { describe, it, expect, vi, beforeEach } from 'vitest'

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

import { carrierTransitDays, resolveCheckoutEddBreakdown, resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { EDD_DEFAULTS, computeEddBreakdown } from '@/lib/shipping/edd'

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
