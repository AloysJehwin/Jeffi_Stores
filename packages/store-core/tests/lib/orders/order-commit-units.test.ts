import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// What commitOrder charges for a cart line bought by a selling unit with GST off, and whole yen for a fractional quantity.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/documents/invoice', () => ({ createDraftInvoice: vi.fn() }))
vi.mock('@/lib/shipping/shipping-rate', () => ({ computeShippingRate: vi.fn() }))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: vi.fn() }))

// Plain functions, so resetAllMocks leaves them alone; a test sets the store and its GST switch.
const store = vi.hoisted(() => ({
  india: { country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', taxRegime: 'in_gst', fyStartMonth: 4, isIndia: true },
  region: null as null | Record<string, unknown>,
  gst: true,
}))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region ?? store.india }))
vi.mock('@/lib/catalog/site-controls', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: store.gst }) }
})

import { cartLineUnitPrice, cartSubtotal, commitOrder, loadActiveCart, type CartLine } from '@/lib/orders/order-commit'
import { queryMany, withTransaction } from '@/lib/shared/db'
import { defaultsForCountry } from '@/lib/region/store-region'

const mockQueryMany = vi.mocked(queryMany)
const mockWithTransaction = vi.mocked(withTransaction)

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const JAPAN = { country: 'JP', isIndia: false, ...defaultsForCountry('JP') }

// Three boxes of 10 at €2 a piece, as loadActiveCart reads them abroad.
function boxLine(overrides: Partial<CartLine> = {}): CartLine {
  return {
    product_id: 'prod-1',
    variant_id: null,
    sub_variant_id: null,
    quantity: 3,
    price_at_addition: 20,
    buy_mode: 'box',
    buy_unit: 'box',
    unit_factor: '10.000000',
    currency: 'EUR',
    products: {
      id: 'prod-1',
      name: 'Nails',
      sku: null,
      base_price: 2,
      price_ex_gst: null,
      gst_percentage: null,
      hsn_code: null,
      category_id: null,
      mrp: null,
      extra_delivery_days: null,
    },
    variant: null,
    sub_variant: null,
    ...overrides,
  }
}

function makeInput(cartItems: CartLine[], amountPaise: number) {
  return {
    mode: 'cart' as const,
    userId: 'user-1',
    user: { email: 't@x.com', phone: null, first_name: 'T', last_name: null },
    addressId: 'addr-1',
    notes: null,
    couponId: null,
    shippingAmount: 0,
    codFeeAmount: 0,
    paymentRecord: { gatewayOrderId: 'g1', paymentId: 'p1', signature: 's1', amountPaise },
    cartItems,
    subtotal: cartSubtotal(cartItems, store.gst),
    taxAmount: 0,
    appliedDiscount: 0,
    businessDiscountAmount: 0,
  }
}

const BERLIN = { city: 'Berlin', state: 'Berlin', postal_code: '10115', country: 'Germany', country_code: 'DE' }
const RAIPUR = { city: 'Raipur', state: 'Chhattisgarh', postal_code: '492001', country: 'India', country_code: 'IN' }

function makeClient(place: Record<string, string> = BERLIN) {
  const address = { id: 'addr-1', user_id: 'user-1', full_name: 'T', phone: '1', address_line1: 'Line 1', address_line2: null, landmark: null, ...place }
  return {
    query: vi
      .fn()
      .mockResolvedValueOnce({ rows: [address] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 'ord-1', order_number: 'ORD-1', total_amount: '60', status: 'confirmed' }] })
      .mockResolvedValue({ rows: [], rowCount: 0 }),
  }
}

const callOf = (client: any, frag: string) => client.query.mock.calls.find((c: any[]) => String(c[0]).includes(frag))

describe('cart lines with GST off and a selling unit', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockQueryMany.mockResolvedValue([])
  })
  afterEach(() => {
    store.region = null
    store.gst = true
  })

  it('loads the factor of buy_mode in the set in force, and the store currency', async () => {
    await loadActiveCart('user-1')
    const sql = String(mockQueryMany.mock.calls[0][0])
    expect(sql).toContain('AS unit_factor')
    expect(sql).toContain('pu.unit = ci.buy_mode')
    expect(sql).toContain("ci.buy_mode <> 'unit'")
    expect(sql).toContain('public.store_currency() AS currency')
  })

  it('prices a box of 10 at €2 a piece as €20, so three boxes are €60', () => {
    expect(cartLineUnitPrice(boxLine(), false)).toBe(20)
    expect(cartSubtotal([boxLine()], false)).toBe(60)
  })

  it('charges €60 in the order, its line and its payment for three boxes of 10 at €2', async () => {
    store.region = GERMANY
    store.gst = false
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeInput([boxLine()], 6000))
    const order = callOf(client, 'INSERT INTO orders')[1]
    expect(order[7]).toBe(60) // subtotal
    expect(order[12]).toBe(60) // total
    expect(order[27]).toBe('EUR')
    const item = callOf(client, 'INSERT INTO order_items')[1]
    expect(item[7]).toBe(3)
    expect(item[8]).toBe(20)
    expect(item[9]).toBe(60)
    expect(callOf(client, 'INSERT INTO payments')[1][2]).toBe('60.00')
  })

  it('charges an Indian store with GST off the ex-GST price times the box', async () => {
    store.gst = false
    const line = boxLine({
      price_at_addition: 2652966.1,
      currency: 'INR',
      products: { ...boxLine().products, base_price: 313050, price_ex_gst: 265296.61, gst_percentage: '18' },
    })
    const client = makeClient(RAIPUR)
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeInput([line], 795889830))
    const item = callOf(client, 'INSERT INTO order_items')[1]
    expect(item[8]).toBe(2652966.1)
    expect(item[9]).toBe(2652966.1 * 3)
    expect(item[10]).toBe(0) // no tax inside an ex-GST price
    expect(callOf(client, 'INSERT INTO orders')[1][7]).toBe(2652966.1 * 3)
  })

  it('applies a length unit factor too', () => {
    // ₹250 a metre bought by the centimetre: ₹2.50 a cm, 40 cm ₹100.
    const cm = boxLine({ quantity: 40, buy_mode: 'cm', buy_unit: 'cm', unit_factor: '0.010000', currency: 'INR', products: { ...boxLine().products, base_price: 295, price_ex_gst: 250 } })
    expect(cartLineUnitPrice(cm, false)).toBe(2.5)
    expect(cartSubtotal([cm], false)).toBe(100)
  })

  it('leaves GST-on lines at their saved price, factor already inside', () => {
    const line = boxLine({ price_at_addition: 2000, currency: 'INR', products: { ...boxLine().products, base_price: 200, price_ex_gst: 169.49 } })
    expect(cartLineUnitPrice(line, true)).toBe(2000)
    expect(cartSubtotal([line], true)).toBe(6000)
  })
})

describe('whole yen for a fractional quantity', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockQueryMany.mockResolvedValue([])
  })
  afterEach(() => {
    store.region = null
    store.gst = true
  })

  // 2.5 m at ¥333 a metre is ¥832.5.
  const metres = () =>
    boxLine({ quantity: 2.5, price_at_addition: 333, buy_mode: 'm', buy_unit: 'm', unit_factor: '1.000000', currency: 'JPY', products: { ...boxLine().products, base_price: 333 } })

  it('rounds the line and the subtotal to whole yen', () => {
    expect(cartSubtotal([metres()], false)).toBe(833)
    expect(cartSubtotal([metres(), metres()], false)).toBe(1666)
  })

  it('stores ¥833 for the line and the order', async () => {
    store.region = JAPAN
    store.gst = false
    const client = makeClient()
    mockWithTransaction.mockImplementation(async (fn: any) => fn(client))
    await commitOrder(makeInput([metres()], 83300))
    const item = callOf(client, 'INSERT INTO order_items')[1]
    expect(item[8]).toBe(333)
    expect(item[9]).toBe(833)
    const order = callOf(client, 'INSERT INTO orders')[1]
    expect(order[7]).toBe(833)
    expect(order[12]).toBe(833)
    expect(order[27]).toBe('JPY')
  })

  it('keeps the INR product unrounded, as before', () => {
    const rupees = boxLine({ quantity: 2.5, price_at_addition: 333.33, buy_mode: 'm', buy_unit: 'm', unit_factor: null, currency: 'INR', products: { ...boxLine().products, base_price: 333.33 } })
    expect(cartSubtotal([rupees], true)).toBe(333.33 * 2.5)
  })
})
