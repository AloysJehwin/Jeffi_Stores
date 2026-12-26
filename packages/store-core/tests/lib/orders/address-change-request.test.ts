import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
const ship = vi.hoisted(() => ({ checkPincodeServiceability: vi.fn(async () => ({ serviceable: true, cod: true })) }))
vi.mock('@/lib/shipping/delhivery', () => ship)
const carrier = vi.hoisted(() => ({ id: 'delhivery', serviceability: vi.fn() }))
vi.mock('@/lib/shipping/providers', () => ({ defaultProvider: async () => carrier }))
const act = vi.hoisted(() => ({ logActivity: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/activity', () => act)
const notify = vi.hoisted(() => ({ createAdminNotification: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/admin-notify', () => notify)
// address-change helpers are pure; needed deps are not invoked at import
vi.mock('@/lib/catalog/gst', () => ({ isInterState: vi.fn(), round2: (n: number) => n }))
vi.mock('@/lib/shipping/edd', () => ({ transitDays: vi.fn(() => 0), eddSettingsFromValues: vi.fn(() => ({})) }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: vi.fn(), getBusinessValues: vi.fn() }))
// India unless a test sets a store abroad; plain values, so clearAllMocks leaves them alone.
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown>, zones: [] as unknown[] }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: async () => store.zones }))
// The order's parcel abroad, as the rate weighs it.
const rate = vi.hoisted(() => ({ zoneParcelGrams: vi.fn<(lines: unknown[], bv: unknown) => Promise<number>>(async () => 0) }))
vi.mock('@/lib/shipping/shipping-rate', () => rate)

import { submitAddressChange, addressZoneCharge, ORDER_ADDRESS_SELECT } from '@/lib/orders/address-change-request'
import { queryMany, queryOne } from '@/lib/shared/db'
import { checkPincodeServiceability } from '@/lib/shipping/delhivery'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { logActivity } from '@/lib/shared/activity'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { defaultsForCountry } from '@/lib/region/store-region'
import { zoneFromRow } from '@/lib/shipping/zones'
import { orderAddressSql } from '@jeffi/gst'

const addr = (over: Record<string, any> = {}) => ({
  id: 'addr-new',
  full_name: 'Cara',
  phone: '900',
  address_line1: 'L1',
  address_line2: null,
  landmark: null,
  city: 'Pune',
  state: 'MH',
  postal_code: '411001',
  country: 'IN',
  ...over,
})

const order = (over: Record<string, any> = {}) => ({
  id: 'o1',
  order_number: 'ORD-1',
  status: 'confirmed',
  awb_number: null,
  irn: null,
  irn_status: null,
  eway_bill_no: null,
  payment_mode: 'prepaid',
  payment_status: 'paid',
  shipping_address_id: 'addr-old',
  customer_name: 'Cara',
  current_address: { full_name: 'Cara', phone: '900', address_line1: 'OldL1', address_line2: null, landmark: null, city: 'Delhi', state: 'DL', postal_code: '110001', country: 'IN' },
  ...over,
})

beforeEach(() => {
  vi.mocked(checkPincodeServiceability).mockResolvedValue({ serviceable: true, cod: true } as any)
})

describe('ORDER_ADDRESS_SELECT', () => {
  it('selects the order with its resolved current address', () => {
    expect(ORDER_ADDRESS_SELECT).toContain(`${orderAddressSql('o')} AS current_address`)
    expect(ORDER_ADDRESS_SELECT).toContain('FROM orders o')
  })
})

describe('submitAddressChange guards', () => {
  it('400 when the order is not changeable (not confirmed)', async () => {
    const r = await submitAddressChange(order({ status: 'processing' }), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 400, error: 'The delivery address can only be changed while the order is confirmed.' })
  })

  it('404 when the chosen address is not found for the user', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null) // address lookup
    const r = await submitAddressChange(order(), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 404, error: 'Address not found' })
    const [sql, params] = vi.mocked(queryOne).mock.calls[0]
    expect(sql).toContain('FROM addresses WHERE id = $1 AND user_id = $2')
    expect(params).toEqual(['addr-new', 'u1'])
  })

  it('400 when the chosen address equals the current one', async () => {
    const same = { ...order().current_address }
    vi.mocked(queryOne).mockResolvedValueOnce(addr({ ...same, id: 'addr-new', postal_code: same.postal_code }))
    const r = await submitAddressChange(order(), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 400, error: 'This is already the delivery address for this order.' })
  })

  it('422 when the new pincode is unserviceable', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(addr())
    vi.mocked(checkPincodeServiceability).mockResolvedValueOnce({ serviceable: false, error: 'No reach' } as any)
    const r = await submitAddressChange(order(), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 422, error: 'No reach', unserviceable: true })
    expect(checkPincodeServiceability).toHaveBeenCalledWith('411001')
  })

  it('422 when COD is unavailable for a COD order', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(addr())
    vi.mocked(checkPincodeServiceability).mockResolvedValueOnce({ serviceable: true, cod: false } as any)
    const r = await submitAddressChange(order({ payment_mode: 'cod' }), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 422, error: 'Cash on delivery is not available to this pincode.' })
  })

  it("asks the store's own carrier, not always Delhivery", async () => {
    carrier.id = 'shiprocket'
    vi.mocked(getBusinessValues).mockResolvedValue({ delhiveryOriginPincode: '560001' } as any)
    try {
      carrier.serviceability.mockResolvedValueOnce({ serviceable: true, cod: true })
      vi.mocked(queryOne).mockResolvedValueOnce(addr()).mockResolvedValueOnce({ id: 'req-1', created_at: '2026-01-01T00:00:00Z' })
      expect((await submitAddressChange(order({ payment_mode: 'cod' }), 'addr-new', 'u1')).ok).toBe(true)
      expect(carrier.serviceability).toHaveBeenCalledWith('411001', expect.objectContaining({ originPin: '560001', cod: true }))
      expect(checkPincodeServiceability).not.toHaveBeenCalled()
    } finally {
      carrier.id = 'delhivery'
    }
  })

  it('leaves the answer to the staff where the store has no carrier to ask', async () => {
    vi.mocked(checkPincodeServiceability).mockResolvedValueOnce({ serviceable: false, cod: false, error: 'Delivery partner not configured.', unconfigured: true } as any)
    vi.mocked(queryOne).mockResolvedValueOnce(addr()).mockResolvedValueOnce({ id: 'req-1', created_at: '2026-01-01T00:00:00Z' })
    expect((await submitAddressChange(order({ payment_mode: 'cod' }), 'addr-new', 'u1')).ok).toBe(true)
    expect(createAdminNotification).toHaveBeenCalledOnce()
  })

  it('skips the serviceability check when the pincode is unchanged', async () => {
    const curPin = order().current_address.postal_code
    vi.mocked(queryOne)
      .mockResolvedValueOnce(addr({ postal_code: curPin, city: 'Delhi', state: 'DL', address_line1: 'Different' }))
      .mockResolvedValueOnce({ id: 'req-1', created_at: '2026-01-01T00:00:00Z' })
    const r = await submitAddressChange(order(), 'addr-new', 'u1')
    expect(r.ok).toBe(true)
    expect(checkPincodeServiceability).not.toHaveBeenCalled()
  })
})

describe('submitAddressChange success', () => {
  it('inserts the request, logs activity, notifies admins', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(addr()) // address lookup
      .mockResolvedValueOnce({ id: 'req-1', created_at: '2026-01-01T00:00:00Z' }) // insert
    const r = await submitAddressChange(order(), 'addr-new', 'u1')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.request.id).toBe('req-1')
      expect(r.request.status).toBe('pending')
      expect(r.request.newAddress.postal_code).toBe('411001')
      expect(r.request.createdAt).toBe('2026-01-01T00:00:00Z')
    }
    const [insSql, insParams] = vi.mocked(queryOne).mock.calls[1] as [string, any[]]
    expect(insSql).toContain('INSERT INTO address_change_requests')
    expect(insParams[0]).toBe('o1')
    expect(insParams[1]).toBe('u1')
    expect(insParams[3]).toBe('addr-new')
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ kind: 'address_change', referenceId: 'o1' }))
    expect(createAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'address_change_requested', entityId: 'req-1' }))
  })

  it('409 on a unique-violation insert', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(addr())
      .mockRejectedValueOnce({ code: '23505' })
    const r = await submitAddressChange(order(), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 409, error: 'An address change request is already pending for this order.' })
  })

  it('rethrows a non-unique insert error', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(addr())
      .mockRejectedValueOnce(new Error('db exploded'))
    await expect(submitAddressChange(order(), 'addr-new', 'u1')).rejects.toThrow('db exploded')
  })
})

describe('submitAddressChange edge branches', () => {
  it('treats payment_status starting with cod as a COD order', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(addr())
    vi.mocked(checkPincodeServiceability).mockResolvedValueOnce({ serviceable: true, cod: false } as any)
    const r = await submitAddressChange(order({ payment_mode: 'prepaid', payment_status: 'cod_pending' }), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 422, error: 'Cash on delivery is not available to this pincode.' })
  })

  it('handles a null current_address (null old snapshot, pincode check runs)', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(addr())
      .mockResolvedValueOnce({ id: 'req-1', created_at: '2026-01-01T00:00:00Z' })
    const r = await submitAddressChange(order({ current_address: null }), 'addr-new', 'u1')
    expect(r.ok).toBe(true)
    // old_address_snapshot param (index 4) is null when there is no current address
    const insParams = vi.mocked(queryOne).mock.calls[1][1] as any[]
    expect(insParams[4]).toBeNull()
    expect(checkPincodeServiceability).toHaveBeenCalledWith('411001')
  })

  it('succeeds and swallows rejecting activity/notification side effects', async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(addr())
      .mockResolvedValueOnce({ id: 'req-9', created_at: '2026-02-02T00:00:00Z' })
    vi.mocked(logActivity).mockRejectedValueOnce(new Error('log down'))
    vi.mocked(createAdminNotification).mockRejectedValueOnce(new Error('notify down'))
    const r = await submitAddressChange(order({ customer_name: null }), 'addr-new', 'u1')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.request.id).toBe('req-9')
    // customer_name null -> 'Customer' fallback in the notification message
    expect(createAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Customer') }))
  })
})

// Abroad the store's zones decide, for a new country as well as a new postcode, and the Indian carrier is never asked.
describe('submitAddressChange in a store abroad', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  const deAddr = (over: Record<string, any> = {}) => addr({ city: 'Munich', state: '', postal_code: '80331', country: 'Germany', country_code: 'DE', ...over })
  const deOrder = () => order({ current_address: { ...order().current_address, city: 'Berlin', state: '', postal_code: '10117', country: 'Germany' } })
  const INSERTED = { id: 'req-1', created_at: '2026-01-01T00:00:00Z' }

  beforeEach(() => {
    store.zones = [zoneFromRow({ id: 'de', name: 'Germany', countries: ['DE'], base_rate: '4.90' })]
  })
  afterEach(() => {
    store.region = null
    store.zones = []
  })

  it('refuses a country in no zone, where India asks the carrier for the pincode', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(addr())
    vi.mocked(checkPincodeServiceability).mockResolvedValueOnce({ serviceable: false, error: 'No reach' } as any)
    expect(await submitAddressChange(order(), 'addr-new', 'u1')).toEqual({ ok: false, status: 422, error: 'No reach', unserviceable: true })

    store.region = GERMANY
    vi.mocked(checkPincodeServiceability).mockClear()
    vi.mocked(queryOne).mockResolvedValueOnce(deAddr({ city: 'San Francisco', state: 'CA', postal_code: '94105', country: 'United States', country_code: 'US' }))
    const r = await submitAddressChange(deOrder(), 'addr-new', 'u1')
    expect(r).toEqual({ ok: false, status: 422, error: 'Delivery is not available to this address.', unserviceable: true })
    expect(checkPincodeServiceability).not.toHaveBeenCalled()
    expect(vi.mocked(queryOne).mock.calls.at(-1)?.[0]).toContain('country_code')
  })

  it('accepts a postcode a zone takes without the carrier, even for a COD order', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(addr()).mockResolvedValueOnce(INSERTED)
    expect((await submitAddressChange(order(), 'addr-new', 'u1')).ok).toBe(true)
    expect(checkPincodeServiceability).toHaveBeenCalledWith('411001')

    store.region = GERMANY
    vi.mocked(checkPincodeServiceability).mockClear()
    vi.mocked(queryOne).mockResolvedValueOnce(deAddr()).mockResolvedValueOnce(INSERTED)
    const r = await submitAddressChange({ ...deOrder(), payment_mode: 'cod' }, 'addr-new', 'u1')
    expect(r.ok).toBe(true)
    expect(checkPincodeServiceability).not.toHaveBeenCalled()
  })

  it('saves the country code with the requested address', async () => {
    store.region = GERMANY
    vi.mocked(queryOne).mockResolvedValueOnce(deAddr()).mockResolvedValueOnce(INSERTED)
    expect((await submitAddressChange(deOrder(), 'addr-new', 'u1')).ok).toBe(true)
    expect(JSON.parse((vi.mocked(queryOne).mock.calls.at(-1)![1] as any[])[5])).toMatchObject({ city: 'Munich', country_code: 'DE' })
  })

  it('checks a new country even when the postcode is the same, where India skips an unchanged pincode', async () => {
    const curPin = order().current_address.postal_code
    vi.mocked(queryOne).mockResolvedValueOnce(addr({ postal_code: curPin, city: 'Delhi', state: 'DL', address_line1: 'Different' })).mockResolvedValueOnce(INSERTED)
    expect((await submitAddressChange(order(), 'addr-new', 'u1')).ok).toBe(true)
    expect(checkPincodeServiceability).not.toHaveBeenCalled()

    store.region = GERMANY
    vi.mocked(queryOne).mockResolvedValueOnce(deAddr({ postal_code: '10117', city: 'New York', state: 'NY', country: 'United States', country_code: 'US' }))
    const r = await submitAddressChange(deOrder(), 'addr-new', 'u1')
    expect(r).toMatchObject({ ok: false, status: 422, unserviceable: true })
  })

  it("refuses a zone that can't take the order's weight, where India weighs nothing", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(addr()).mockResolvedValueOnce(INSERTED)
    expect((await submitAddressChange(order(), 'addr-new', 'u1')).ok).toBe(true)
    expect(queryMany).not.toHaveBeenCalled()

    store.region = GERMANY
    store.zones = [zoneFromRow({ id: 'de', name: 'Germany', countries: ['DE'], base_rate: '0', weight_bands: [{ upToKg: 5, price: 6.9 }, { upToKg: 30, price: 19.9 }] })]
    const lines = [{ product_id: 'p1', variant_id: null, sub_variant_id: null, quantity: '2', buy_unit: 'box' }]
    vi.mocked(queryMany).mockResolvedValueOnce(lines)
    rate.zoneParcelGrams.mockResolvedValueOnce(40000)
    vi.mocked(queryOne).mockResolvedValueOnce(deAddr())
    expect(await submitAddressChange(deOrder(), 'addr-new', 'u1')).toEqual({ ok: false, status: 422, error: 'Delivery is not available to this address.', unserviceable: true })
    expect(vi.mocked(queryMany).mock.calls[0]).toEqual([expect.stringContaining('is_digital IS NOT TRUE'), ['o1']])
    expect(rate.zoneParcelGrams.mock.calls[0][0]).toEqual([{ productId: 'p1', variantId: null, subVariantId: null, quantity: 2, buyUnit: 'box' }])

    // 20 kg fits the 30 kg band; the price is left as it is.
    vi.mocked(queryMany).mockResolvedValueOnce(lines)
    rate.zoneParcelGrams.mockResolvedValueOnce(20000)
    vi.mocked(queryOne).mockResolvedValueOnce(deAddr()).mockResolvedValueOnce(INSERTED)
    expect((await submitAddressChange(deOrder(), 'addr-new', 'u1')).ok).toBe(true)
  })
})

describe('addressZoneCharge', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  const zurich = { postal_code: '8001', country: 'Switzerland' }
  const line = (quantity: string) => [{ product_id: 'p1', variant_id: null, sub_variant_id: null, quantity, buy_unit: null }]
  const swiss = (over: Record<string, any> = {}) =>
    zoneFromRow({ id: 'ch', name: 'Switzerland', countries: ['CH'], base_rate: '0', weight_bands: [{ upToKg: 2, price: 24.9 }, { upToKg: 10, price: 39.9 }], ...over })

  afterEach(() => {
    store.region = null
    store.zones = []
  })

  it('is null in India, where nothing is weighed', async () => {
    store.zones = [swiss()]
    expect(await addressZoneCharge('o1', zurich, 50)).toBeNull()
    expect(queryMany).not.toHaveBeenCalled()
  })
  it("prices the order's parcel in the zone that takes the new address", async () => {
    store.region = GERMANY
    store.zones = [zoneFromRow({ id: 'de', name: 'Germany', countries: ['DE'], base_rate: '4.90' }), swiss()]
    vi.mocked(queryMany).mockResolvedValueOnce(line('1'))
    rate.zoneParcelGrams.mockResolvedValueOnce(1500)
    expect(await addressZoneCharge('o1', zurich, 50)).toEqual({ charge: 24.9, free: false })
    // Free above the zone's threshold.
    store.zones = [swiss({ free_shipping_threshold: '40' })]
    vi.mocked(queryMany).mockResolvedValueOnce(line('1'))
    rate.zoneParcelGrams.mockResolvedValueOnce(1500)
    expect(await addressZoneCharge('o1', zurich, 50)).toEqual({ charge: 0, free: true })
  })
  it('is null when no zone takes the address, or none takes a parcel this heavy', async () => {
    store.region = GERMANY
    store.zones = [swiss()]
    expect(await addressZoneCharge('o1', { postal_code: '10001', country: 'United States' }, 50)).toBeNull()
    vi.mocked(queryMany).mockResolvedValueOnce(line('3'))
    rate.zoneParcelGrams.mockResolvedValueOnce(12000)
    expect(await addressZoneCharge('o1', zurich, 50)).toBeNull()
  })
})
