import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

// The unit a line is weighed in (a box of 10 weighs ten pieces abroad) and light items abroad, against India's rate,
// which weighs the default unit and lifts a light item to the default weight, as before.

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(async () => null), queryMany: vi.fn(), withTransaction: vi.fn() }))
// A box holds 10 pieces; the default unit is one piece.
const units = vi.hoisted(() => ({ piecesPerUnit: vi.fn(async (lines: { unit?: string | null }[]) => lines.map(l => (l.unit === 'box' ? 10 : 1))) }))
vi.mock('@/lib/catalog/unit-factor', () => units)
vi.mock('@/lib/shipping/shipping', () => ({ packIntoCartons: vi.fn(), fallbackShippingRate: vi.fn(), CARTON_MAX_WEIGHT_GRAMS: 20000 }))
vi.mock('@/lib/shipping/delivery-settings', () => ({ getDeliverySettings: vi.fn(), applyDeliveryRules: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: vi.fn() }))
vi.mock('@/lib/shipping/delhivery', () => ({ checkPincodeServiceability: vi.fn(), listDelhiveryPickupLocations: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => ({
  getCurrentTenantId: vi.fn(() => null),
  resolveTenantId: vi.fn(async () => null),
  billingTenantId: vi.fn(async () => '00000000-0000-0000-0000-000000000000'),
}))
vi.mock('@/lib/integrations/resolve', () => ({
  resolveDelhiveryToken: vi.fn(async () => null),
  resolveShiprocketAuth: vi.fn(async () => null),
  hasOwnDelhiveryToken: vi.fn(async () => false),
  hasOwnShiprocketAuth: vi.fn(async () => false),
}))
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})
vi.stubGlobal('fetch', vi.fn())

import { POST } from '@storefront/app/api/(public)/shipping/rate/route'
import { queryMany } from '@/lib/shared/db'
import { packIntoCartons, fallbackShippingRate } from '@/lib/shipping/shipping'
import { getDeliverySettings, applyDeliveryRules } from '@/lib/shipping/delivery-settings'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { checkPincodeServiceability, listDelhiveryPickupLocations } from '@/lib/shipping/delhivery'
import { defaultsForCountry } from '@/lib/region/store-region'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const product = (grams: number) => ({ id: 'prod-1', name: 'Anchor', weight_grams: String(grams), package_type: null, length_cm: null, breadth_cm: null, height_cm: null })
const zone = (bands: { upToKg: number; price: number }[]) => ({
  id: 'z-de',
  name: 'Germany',
  countries: ['DE'],
  postcodes: [],
  sort_order: 0,
  base_rate: '0',
  weight_bands: bands,
  free_shipping_threshold: null,
  transit_days_min: null,
  transit_days_max: null,
  is_active: true,
})
const BANDS = [zone([{ upToKg: 5, price: 6.9 }, { upToKg: 30, price: 19.9 }])]

const rate = async (body: object) => (await POST(new Request('http://localhost/api/shipping/rate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as any)).json()
// Abroad: the product row, then the zones.
const abroad = (grams: number, zones: unknown[], cartItems: object[]) => {
  vi.mocked(queryMany).mockResolvedValueOnce([product(grams)]).mockResolvedValueOnce(zones as any)
  return rate({ destinationPin: '10117', country: 'DE', cartItems })
}
// India: the carrier's fallback prices 1 per 100 g of what was packed.
const india = (grams: number, cartItems: object[]) => {
  vi.mocked(queryMany).mockResolvedValueOnce([product(grams)])
  return rate({ destinationPin: '400053', cartItems })
}

describe('POST /api/shipping/rate: the unit a line is weighed in', () => {
  beforeEach(() => {
    vi.mocked(getBusinessValues).mockResolvedValue({ codSurchargeFlat: 40, codSurchargePct: 2, shippingMinCharge: 0, shippingMaxCharge: 0, delhiveryOriginPincode: '492001', defaultProductWeightG: 500, defaultWeightG: 50, pickupLocation: '' } as any)
    vi.mocked(checkPincodeServiceability).mockResolvedValue({ serviceable: true, cod: true, prepaid: true } as any)
    vi.mocked(listDelhiveryPickupLocations).mockResolvedValue([])
    vi.mocked(getDeliverySettings).mockResolvedValue({ enabled: true, freeThreshold: 0, rules: [] } as any)
    vi.mocked(packIntoCartons).mockImplementation(((items: { weightGrams: number; quantity: number }[]) => [{ chargedWeightGrams: items.reduce((s, i) => s + i.weightGrams * i.quantity, 0) }]) as any)
    vi.mocked(fallbackShippingRate).mockImplementation((({ chargedWeightGrams }: { chargedWeightGrams: number }) => ({ charge: chargedWeightGrams / 100, zone: 'A', source: 'fallback' })) as any)
    vi.mocked(applyDeliveryRules).mockImplementation((({ baseCharge }: { baseCharge: number }) => ({ charge: baseCharge, source: 'as_is' })) as any)
  })
  afterEach(() => {
    store.region = null
  })

  it('abroad weighs a box of 10 as ten pieces: one box takes the 30 kg band, two are refused', async () => {
    store.region = GERMANY
    expect(await abroad(2000, BANDS, [{ productId: 'prod-1', quantity: 1 }])).toMatchObject({ charge: 6.9, chargedWeightGrams: 2000, serviceable: true })
    expect(await abroad(2000, BANDS, [{ productId: 'prod-1', quantity: 1, buyUnit: 'box' }])).toMatchObject({ charge: 19.9, chargedWeightGrams: 20000, serviceable: true })
    expect(await abroad(2000, BANDS, [{ productId: 'prod-1', quantity: 2, buyUnit: 'box' }])).toMatchObject({ serviceable: false, refusal: 'weight', charge: 0 })
    expect(units.piecesPerUnit).toHaveBeenLastCalledWith([expect.objectContaining({ productId: 'prod-1', unit: 'box' })])
  })

  it('India prices the same cart as it always has: the default unit, whatever unit is sent', async () => {
    const piece = await india(2000, [{ productId: 'prod-1', quantity: 2 }])
    expect(piece).toMatchObject({ charge: 40, source: 'fallback', serviceable: true })
    expect(await india(2000, [{ productId: 'prod-1', quantity: 2, buyUnit: 'box' }])).toEqual(piece)
    expect(units.piecesPerUnit).toHaveBeenLastCalledWith([expect.objectContaining({ productId: 'prod-1', unit: undefined })])
  })

  it('abroad weighs a light item as it is; India still lifts it to the default weight', async () => {
    store.region = GERMANY
    const light = [zone([{ upToKg: 0.1, price: 1.9 }, { upToKg: 1, price: 3.9 }])]
    expect(await abroad(5, light, [{ productId: 'prod-1', quantity: 12 }])).toMatchObject({ charge: 1.9, chargedWeightGrams: 60 })
    store.region = null
    expect(await india(5, [{ productId: 'prod-1', quantity: 12 }])).toMatchObject({ charge: 6 })
    expect(vi.mocked(packIntoCartons).mock.calls.at(-1)![0]).toEqual([expect.objectContaining({ weightGrams: 50, quantity: 12 })])
  })
})
