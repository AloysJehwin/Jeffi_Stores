import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const h = vi.hoisted(() => ({
  region: vi.fn(),
  zones: vi.fn(),
  provider: vi.fn(),
  pin: vi.fn(),
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: h.region }))
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: h.zones }))
vi.mock('@/lib/shipping/providers', () => ({ defaultProvider: h.provider }))
vi.mock('@/lib/shipping/delhivery', () => ({ checkPincodeServiceability: h.pin }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: async () => ({ delhiveryOriginPincode: '492001' }) }))

import { checkoutServiceability } from '@/lib/shipping/serviceability'
import { zoneServiceability } from '@/lib/shipping/zone-check'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { zoneFromRow } from '@/lib/shipping/zones'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
// What a store abroad with no courier account gets: the manual carrier, which serves nothing.
const manual = { id: 'manual', serviceability: vi.fn(async () => ({ serviceable: false, pickup: false, cod: false, prepaid: false })) }
const zones = [
  zoneFromRow({ id: 'de', name: 'Germany', countries: ['DE'], sort_order: 0, base_rate: '4.90' }),
  zoneFromRow({ id: 'uk', name: 'UK', countries: ['GB'], postcodes: ['SW', 'E1'], sort_order: 1, base_rate: '14.90' }),
]

beforeEach(() => {
  vi.clearAllMocks()
  h.zones.mockResolvedValue(zones)
  h.provider.mockResolvedValue(manual)
  h.pin.mockResolvedValue({ serviceable: true, pickup: true, cod: true, prepaid: true })
})

describe('checkoutServiceability', () => {
  it('abroad, the zones decide with no courier account; India still asks its carrier', async () => {
    h.region.mockResolvedValue(INDIA_REGION)
    h.provider.mockResolvedValueOnce({ id: 'delhivery' })
    expect(await checkoutServiceability('411001', { country: 'IN' })).toEqual({ serviceable: true, pickup: true, cod: true, prepaid: true })
    expect(h.pin).toHaveBeenCalledWith('411001')
    expect(h.zones).not.toHaveBeenCalled()

    h.region.mockResolvedValue(GERMANY)
    expect(await checkoutServiceability('10115', { country: 'DE' })).toMatchObject({ serviceable: true, cod: false, prepaid: true })
    expect(manual.serviceability).not.toHaveBeenCalled()
  })

  it('abroad, refuses a country no zone lists, where India passes the same call to its carrier', async () => {
    h.region.mockResolvedValue(INDIA_REGION)
    h.provider.mockResolvedValueOnce({ id: 'delhivery' })
    expect((await checkoutServiceability('411001', { country: 'US' })).serviceable).toBe(true)

    h.region.mockResolvedValue(GERMANY)
    expect(await checkoutServiceability('94105', { country: 'US' })).toEqual({ serviceable: false, pickup: false, cod: false, prepaid: false, miss: 'country' })
  })

  it('abroad, refuses a postcode outside the zone areas as an area miss', async () => {
    h.region.mockResolvedValue(GERMANY)
    expect((await checkoutServiceability('SW1A 1AA', { country: 'GB' })).serviceable).toBe(true)
    expect(await checkoutServiceability('M1 1AE', { country: 'GB' })).toMatchObject({ serviceable: false, miss: 'area' })
  })

  it('abroad, the store country is the default and no zones at all refuse every address', async () => {
    h.region.mockResolvedValue(GERMANY)
    expect((await checkoutServiceability('10115')).serviceable).toBe(true)
    h.zones.mockResolvedValue([])
    expect(await checkoutServiceability('10115', { country: 'DE' })).toMatchObject({ serviceable: false, miss: 'country' })
  })
})

describe('zoneServiceability', () => {
  it('is null in India, so the carrier decides there', async () => {
    h.region.mockResolvedValue(INDIA_REGION)
    expect(await zoneServiceability('411001', 'IN')).toBeNull()
    h.region.mockResolvedValue(GERMANY)
    expect(await zoneServiceability('10115', 'DE')).toMatchObject({ serviceable: true })
  })

  it('reads a region that fails as India', async () => {
    h.region.mockRejectedValue(new Error('down'))
    expect(await zoneServiceability('10115', 'DE')).toBeNull()
  })
})
