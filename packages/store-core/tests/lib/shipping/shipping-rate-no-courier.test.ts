import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION } from '@/lib/region/store-region'

vi.mock('server-only', () => ({}))
const h = vi.hoisted(() => {
  const service = vi.fn()
  return { service, enabled: vi.fn(), delhivery: { id: 'delhivery', pickupLocations: { list: async () => [] }, serviceability: (...a: unknown[]) => service(...a) } }
})
vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async () => ({ rows: [] })),
  queryMany: vi.fn(async () => [{ id: 'p1', name: 'Drill', weight_grams: 900 }]),
  queryOne: vi.fn(async () => null),
}))
vi.mock('@/lib/catalog/unit-factor', () => ({ piecesPerUnit: async (lines: unknown[]) => lines.map(() => 1) }))
vi.mock('@/lib/catalog/site-controls', () => ({
  getBusinessValues: async () => ({ delhiveryOriginPincode: '492001', pickupLocation: '', defaultProductWeightG: 500, defaultWeightG: 500 }),
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => INDIA_REGION }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenantId: () => 't1' }))
vi.mock('@/lib/shipping/providers', () => ({ defaultProvider: async () => h.delhivery, enabledProviders: () => h.enabled() }))

import { computeShippingRate } from '@/lib/shipping/shipping-rate'

const input = { destinationPin: '411001', cartItems: [{ productId: 'p1', quantity: 1 }], subtotal: 1000 }

describe('computeShippingRate in an Indian store', () => {
  beforeEach(() => {
    h.service.mockReset()
    h.service.mockResolvedValue({ serviceable: false, pickup: false, cod: false, prepaid: false, error: 'Delivery partner not configured.' })
  })

  it('says no courier can book for the store, so checkout asks for no other address', async () => {
    h.enabled.mockResolvedValue([])
    expect(await computeShippingRate(input)).toMatchObject({ serviceable: false, source: 'no_courier' })
  })

  it('keeps an address the courier does not serve as unserviceable', async () => {
    h.enabled.mockResolvedValue([h.delhivery])
    expect(await computeShippingRate(input)).toMatchObject({ serviceable: false, source: 'unserviceable' })
  })

  it('does not take a failed courier lookup for no courier', async () => {
    h.enabled.mockRejectedValue(new Error('lookup failed'))
    expect(await computeShippingRate(input)).toMatchObject({ serviceable: false, source: 'unserviceable' })
  })
})
