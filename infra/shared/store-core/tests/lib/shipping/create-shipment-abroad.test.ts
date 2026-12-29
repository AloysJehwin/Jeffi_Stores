import { describe, it, expect, vi, beforeEach } from 'vitest'
import { orderAddressJoinSql } from '@jeffi/gst'
import { defaultsForCountry } from '@/lib/region/store-region'

// A store abroad books from its default warehouse with the order's own products and no six-digit PIN rule; India keeps
// its rules and text.
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
// `row`: what the address book says by now. The shared join gives the order's kept address, a join of its own would give this.
const db = vi.hoisted(() => ({ order: {} as Record<string, unknown>, row: {} as Record<string, unknown> }))
const createShipment = vi.hoisted(() => vi.fn())
const consignee = vi.hoisted(() => vi.fn((_input: unknown) => ({ ok: true, name: 'Lena Vogel', phone: '+4915123456789', address: 'Invalidenstr. 1', city: 'Berlin', state: '' })))

vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(async (sql: string) => {
    if (sql.includes('FROM warehouses')) return WAREHOUSE
    if (!sql.includes('FROM orders o')) return null
    return { ...db.order, ...(sql.includes(orderAddressJoinSql('sa', 'o')) ? {} : db.row) }
  }),
  queryMany: vi.fn(async () => ITEMS),
  query: vi.fn(async () => ({ rows: [], rowCount: 1 })),
}))
vi.mock('@/lib/catalog/gst', () => ({ round2: (n: number) => Math.round(n * 100) / 100 }))
vi.mock('@/lib/shipping/shipping', () => ({
  computeShipmentDims: vi.fn(() => ({ chargedWeightGrams: 500, breadth_cm: 10, height_cm: 5, length_cm: 15 })),
  fallbackShippingRate: vi.fn(() => ({ charge: 40 })),
}))
vi.mock('@/lib/shared/notify', () => ({ notifyOrderShipped: vi.fn(async () => {}) }))
vi.mock('@/lib/catalog/site-controls', () => ({
  getBusinessValues: vi.fn(async () => ({ delhiveryOriginPincode: '492001', pickupLocation: 'Main', sellerName: 'Seller', sellerAddress: 'Raipur', sellerPhone: '9999999999' })),
}))
vi.mock('@/lib/catalog/brand', () => ({ storeOrigin: async () => ({ city: 'Raipur', state: 'CG' }) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn(async () => 't1'), getCurrentTenant: vi.fn(() => null) }))
vi.mock('@/lib/shipping/delhivery', () => ({ courierConsignee: consignee }))
vi.mock('@/lib/shipping/providers', () => ({
  carrierForBooking: vi.fn(async () => ({
    ok: true,
    provider: { id: 'delhivery', label: 'Courier', pickupLocations: { list: async () => [] }, createShipment, cancelShipment: vi.fn() },
  })),
}))
vi.mock('@/lib/shipping/delhivery-account', () => ({ resolveShippingAccount: vi.fn(async () => ({ ok: true, mode: 'own' })) }))
vi.mock('@/lib/payments/wallet', () => ({ checkWalletForShipment: vi.fn(), chargeDeliveryEstimate: vi.fn() }))
vi.mock('@/lib/shipping/courier-edd', () => ({ applyCourierEdd: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ completeAutoTask: vi.fn(async () => {}) }))
vi.mock('@/lib/packing/boxes', () => ({ attachPackSpecs: vi.fn(async () => {}) }))
const readyToShip = vi.hoisted(() => vi.fn(async (_id: string, _status: string) => null as null | { why: string; values?: Record<string, string> }))
vi.mock('@/lib/orders/placement', () => ({ readyToShip }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: async (key: string, values?: object) => `${key} ${JSON.stringify(values)}` }))

import { createOrderShipment, contentsOf } from '@/lib/shipping/create-shipment'

const WAREHOUSE = { name: 'Hamburg', address: 'Speicherstadt 1', address_line2: 'Halle 2', phone: '+494012345678', city: 'Hamburg', state: '', pincode: '20095' }
const ITEMS = [
  { product_name: 'Steel Bolt', variant_name: '', line_qty: 2, unit_price: 10, pieces: 2, weight_grams: 100 },
  { product_name: 'Wood Screw', variant_name: '', line_qty: 1, unit_price: 5, pieces: 1, weight_grams: 50 },
  { product_name: 'Steel Bolt', variant_name: 'M8', line_qty: 1, unit_price: 12, pieces: 1, weight_grams: 100 },
]
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const order = (postal_code: string) => ({
  id: 'o1', order_number: 'ORD-1', postal_code, full_name: 'Lena Vogel', address_line1: 'Invalidenstr. 1', city: 'Berlin', state: '',
  consignee_phone: '+4915123456789', payment_mode: 'prepaid', payment_status: 'paid', total_amount: 32, shipping_amount: 0,
  created_at: '2026-12-01T10:00:00Z', physical_item_count: 3, awb_number: null, delivery_speed: null, source: null, user_id: 'u1',
})

describe('contentsOf', () => {
  it('names each product once, in one line of at most 100 characters', () => {
    expect(contentsOf(ITEMS)).toBe('Steel Bolt, Wood Screw')
    expect(contentsOf([{ product_name: 'x'.repeat(120) }])).toHaveLength(100)
    expect(contentsOf([{ product_name: ' ' }, { product_name: null }])).toBe('Goods')
  })
})

describe('createOrderShipment for a store abroad', () => {
  beforeEach(() => {
    store.region = null
    db.row = {}
    createShipment.mockReset()
    createShipment.mockResolvedValue({ ok: true, awb: 'AWB1', estimatedDeliveryDate: null })
  })

  it('books a German postcode from the default warehouse with the products, where India refuses it', async () => {
    store.region = GERMANY
    db.order = order('10115')
    expect((await createOrderShipment('o1')).ok).toBe(true)
    const abroad = createShipment.mock.calls[0][0]
    expect(abroad.consignee.pin).toBe('10115')
    expect(abroad.productDesc).toBe('Steel Bolt, Wood Screw')
    expect(abroad.origin).toEqual({ pin: '20095', address: 'Speicherstadt 1, Halle 2', phone: '+494012345678', sellerName: 'Hamburg', city: 'Hamburg', state: '' })

    store.region = null
    createShipment.mockClear()
    expect(await createOrderShipment('o1')).toEqual({ ok: false, status: 422, body: { error: 'Order has invalid or missing delivery pincode' } })
    expect(createShipment).not.toHaveBeenCalled()
  })

  it('keeps India on its own origin and description', async () => {
    db.order = order('411001')
    expect((await createOrderShipment('o1')).ok).toBe(true)
    const india = createShipment.mock.calls[0][0]
    expect(india.productDesc).toBe('Hardware / Fasteners')
    expect(india.origin).toEqual({ pin: '492001', address: 'Raipur', phone: '9999999999', sellerName: 'Seller', city: 'Raipur', state: 'CG' })
  })

  it('takes the goods out of stock before it books an order, confirmed or on processing, and books nothing without them', async () => {
    db.order = { ...order('411001'), status: 'confirmed' }
    readyToShip.mockResolvedValueOnce({ why: 'stock', values: { items: 'Bolt (1/2)' } })
    expect(await createOrderShipment('o1')).toEqual({ ok: false, status: 409, body: { error: 'startProcessing.stock {"items":"Bolt (1/2)"}' } })
    expect(createShipment).not.toHaveBeenCalled()

    readyToShip.mockClear()
    expect((await createOrderShipment('o1')).ok).toBe(true)
    expect(readyToShip).toHaveBeenCalledExactlyOnceWith('o1', 'confirmed')

    readyToShip.mockClear()
    createShipment.mockClear()
    db.order = { ...order('411001'), status: 'processing' }
    readyToShip.mockResolvedValueOnce({ why: 'stock', values: { items: 'Bolt (0/2)' } })
    expect(await createOrderShipment('o1')).toEqual({ ok: false, status: 409, body: { error: 'startProcessing.stock {"items":"Bolt (0/2)"}' } })
    expect(readyToShip).toHaveBeenCalledExactlyOnceWith('o1', 'processing')
    expect(createShipment).not.toHaveBeenCalled()
    expect((await createOrderShipment('o1')).ok).toBe(true)
  })

  it.each([
    ['edited', { full_name: 'Someone else', address_line1: '9 New Road', city: 'Pune', state: 'Maharashtra', postal_code: '411001', consignee_phone: '9000000002' }],
    ['deleted', { full_name: null, address_line1: null, city: null, state: null, postal_code: null, consignee_phone: null }],
  ])('sends the parcel to the address the order was placed with after the shopper %s it in the address book', async (_what, row) => {
    db.order = { ...order('682001'), full_name: 'Asha Rao', address_line1: '12 Old Road', city: 'Kochi', state: 'Kerala', consignee_phone: '9000000001' }
    db.row = row
    expect((await createOrderShipment('o1')).ok).toBe(true)
    expect(createShipment.mock.calls[0][0].consignee.pin).toBe('682001')
    expect(consignee.mock.calls.at(-1)![0]).toMatchObject({
      name: 'Asha Rao',
      phones: ['9000000001', undefined],
      addressParts: ['12 Old Road', undefined, undefined],
      city: 'Kochi',
      state: 'Kerala',
    })
  })
})
