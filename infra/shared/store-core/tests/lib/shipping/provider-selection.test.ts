import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockQueryOne, mockDelhivery, mockShiprocket, mockCp, mockOwnDh, mockOwnSr } = vi.hoisted(() => ({ mockQueryOne: vi.fn(), mockDelhivery: vi.fn(), mockShiprocket: vi.fn(), mockCp: vi.fn(), mockOwnDh: vi.fn(), mockOwnSr: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryMany: vi.fn(), queryOne: mockQueryOne }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: mockCp }) }))
vi.mock('@/lib/integrations/resolve', () => ({
  resolveDelhiveryToken: mockDelhivery,
  resolveShiprocketAuth: mockShiprocket,
  hasOwnDelhiveryToken: mockOwnDh,
  hasOwnShiprocketAuth: mockOwnSr,
}))
vi.mock('@/lib/shipping/providers/delhivery', () => ({ delhiveryProvider: { id: 'delhivery', label: 'Delhivery' } }))
vi.mock('@/lib/shipping/providers/shiprocket', () => ({ shiprocketProvider: { id: 'shiprocket', label: 'Shiprocket' } }))
const mockRegion = vi.hoisted(() => vi.fn())
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: mockRegion }))

import { carrierForBooking, getProvider, providerForOrder, defaultProvider, enabledProviders, invalidateDefaultProvider } from '@/lib/shipping/providers'
import { invalidateCourierRegistry } from '@/lib/shipping/providers/registry'

beforeEach(() => {
  vi.clearAllMocks()
  invalidateDefaultProvider()
  invalidateCourierRegistry()
  mockCp.mockResolvedValue({ rows: [] })
  mockRegion.mockResolvedValue({ country: 'IN', isIndia: true })
})

describe('provider selection', () => {
  it('getProvider falls back to Delhivery for ids that are not carrier names', () => {
    expect(getProvider('shiprocket').id).toBe('shiprocket')
    expect(getProvider('Not a carrier!').id).toBe('delhivery')
    expect(getProvider(null).id).toBe('delhivery')
    // A slug-shaped name is a registry courier, checked when it is used.
    expect(getProvider('bogus').id).toBe('bogus')
  })

  it('providerForOrder reads the order row, legacy rows are Delhivery', () => {
    expect(providerForOrder({ shipping_provider: 'shiprocket' }).id).toBe('shiprocket')
    expect(providerForOrder({}).id).toBe('delhivery')
    expect(providerForOrder(null).id).toBe('delhivery')
  })

  it('defaultProvider reads site_settings and falls back to Delhivery', async () => {
    mockQueryOne.mockResolvedValueOnce({ value: 'shiprocket' })
    expect((await defaultProvider()).id).toBe('shiprocket')
    invalidateDefaultProvider()
    mockQueryOne.mockResolvedValueOnce(null)
    expect((await defaultProvider()).id).toBe('delhivery')
  })

  it('enabledProviders lists the carriers whose credentials resolve', async () => {
    mockDelhivery.mockResolvedValue('tok')
    mockShiprocket.mockResolvedValue(null)
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual(['delhivery'])
    mockShiprocket.mockResolvedValue({ email: 'a', password: 'b' })
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual(['delhivery', 'shiprocket'])
  })
})

describe('carrierForBooking', () => {
  const flags = (kind: string, own_delhivery: boolean, own_shiprocket: boolean) => mockCp.mockResolvedValue({ rows: [{ kind, own_delhivery, own_shiprocket }] })
  beforeEach(() => {
    mockDelhivery.mockResolvedValue('tok')
    mockShiprocket.mockResolvedValue({ email: 'a', password: 'b' })
    mockOwnDh.mockResolvedValue(true)
    mockOwnSr.mockResolvedValue(true)
    mockQueryOne.mockResolvedValue({ value: 'delhivery' })
  })

  it('prepaid orders keep the requested or default carrier', async () => {
    flags('store', false, false)
    const r = await carrierForBooking('t1', { cod: false, requested: 'shiprocket' })
    expect(r).toMatchObject({ ok: true, provider: { id: 'shiprocket' } })
  })

  it('COD stays on the default carrier when it is an own account', async () => {
    flags('store', true, false)
    expect(await carrierForBooking('t1', { cod: true })).toMatchObject({ ok: true, provider: { id: 'delhivery' } })
  })

  it('COD moves to the own carrier when the default is platform-billed and none was requested', async () => {
    flags('store', false, true)
    expect(await carrierForBooking('t1', { cod: true })).toMatchObject({ ok: true, provider: { id: 'shiprocket' } })
  })

  it('COD on an explicitly requested platform carrier is refused', async () => {
    flags('store', false, true)
    const r = await carrierForBooking('t1', { cod: true, requested: 'delhivery' })
    expect(r.ok).toBe(false)
    expect((r as any).error).toMatch(/own carrier account/)
  })

  it('COD with no own carrier is refused, the flagship is exempt', async () => {
    flags('store', false, false)
    expect((await carrierForBooking('t1', { cod: true })).ok).toBe(false)
    flags('flagship', false, false)
    expect((await carrierForBooking('t1', { cod: true })).ok).toBe(true)
  })
})

describe('outside India', () => {
  beforeEach(() => {
    mockRegion.mockResolvedValue({ country: 'DE', isIndia: false })
    mockDelhivery.mockResolvedValue('tok')
    mockShiprocket.mockResolvedValue({ email: 'a', password: 'b' })
  })

  it('defaults to the manual carrier, even over a saved Delhivery or Shiprocket', async () => {
    mockQueryOne.mockResolvedValueOnce(null)
    expect((await defaultProvider('t1')).id).toBe('manual')
    invalidateDefaultProvider()
    mockQueryOne.mockResolvedValueOnce({ value: 'shiprocket' })
    expect((await defaultProvider('t1')).id).toBe('manual')
  })

  it('keeps each store its own default', async () => {
    mockQueryOne.mockResolvedValue(null)
    expect((await defaultProvider('t-de')).id).toBe('manual')
    mockRegion.mockResolvedValue({ country: 'IN', isIndia: true })
    expect((await defaultProvider('t-in')).id).toBe('delhivery')
  })

  it('lists neither Delhivery nor Shiprocket, whatever credentials resolve', async () => {
    expect((await enabledProviders('t1')).map(p => p.id)).toEqual([])
  })

  it('refuses a booking on an India-only carrier', async () => {
    const r = await carrierForBooking('t1', { cod: false, requested: 'delhivery' })
    expect(r.ok).toBe(false)
    expect((r as any).error).toMatch(/within India/)
  })
})
