import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A line bought by a selling unit with GST off is charged the ex-GST price times the unit's factor, and a store
// abroad charges in its own currency: whole yen for 2.5 m.

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/email', () => ({
  sendOrderConfirmationEmail: vi.fn().mockResolvedValue(undefined),
  sendNewOrderNotification: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/catalog/gst', () => ({
  isInterState: vi.fn().mockReturnValue(false),
  calculateGST: vi.fn().mockReturnValue({ taxableAmount: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 }),
  round2: (n: number) => Math.round(n * 100) / 100,
}))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/shared/auto-tasks', () => ({ createAutoTask: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/shared/ai-feedback', () => ({ recordImplicitSignalsForProducts: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/orders/order-commit', () => ({
  quoteShipping: vi.fn().mockResolvedValue({ shipping: 0, codFee: 0 }),
  validateCouponForUser: vi.fn(),
}))
vi.mock('@/lib/documents/invoice', () => ({ createDraftInvoice: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/catalog/business-discount', () => ({ getBusinessDiscountMap: vi.fn().mockResolvedValue({}) }))
vi.mock('@/lib/shared/sms', () => ({ sendOrderConfirmedSMS: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: vi.fn().mockResolvedValue({
    razorpayEnabled: true,
    codEnabled: true,
    bankTransferEnabled: true,
    gstEnabled: false,
    inventoryValidationEnabled: true,
    smsEnabled: true,
    whatsappEnabled: true,
  }),
  getBusinessValues: vi.fn().mockResolvedValue({
    codSurchargeFlat: 0,
    codSurchargePct: 0,
    shippingMinCharge: 0,
    shippingMaxCharge: 0,
    orderAutoCancelMinutes: 10,
    returnStandardCharge: 0,
    delhiveryOriginPincode: '110001',
    businessStateCode: '22',
    defaultProductWeightG: 500,
    defaultWeightG: 50,
    pickupLocation: '',
    sellerName: '',
    sellerAddress: '',
    sellerPhone: '',
  }),
}))
vi.mock('@/lib/shipping/serviceability', () => ({
  checkoutServiceability: vi.fn().mockResolvedValue({ serviceable: true, cod: true, prepaid: true }),
}))
vi.mock('@/lib/shipping/delhivery', () => ({
  checkPincodeServiceability: vi.fn().mockResolvedValue({ serviceable: true, cod: true, prepaid: true }),
}))
vi.mock('@/lib/shipping/edd', () => ({ computeEdd: vi.fn().mockReturnValue('2026-09-30') }))
vi.mock('@/lib/shipping/edd-resolve', () => ({ resolveCheckoutEdd: vi.fn().mockResolvedValue('2026-09-30') }))
vi.mock('@/lib/orders/placement', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/orders/placement')>()),
  checkoutStockError: vi.fn().mockResolvedValue(null),
}))

// A plain function, so clearAllMocks leaves it alone; each test sets the store.
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))

import { POST } from '@storefront/app/api/(public)/orders/create/route'
import * as db from '@/lib/shared/db'
import * as jwt from '@/lib/auth/jwt'
import { defaultsForCountry } from '@/lib/region/store-region'

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const JAPAN = { country: 'JP', isIndia: false, ...defaultsForCountry('JP') }

const AUTH_USER = { userId: 'user-123', email: 'test@example.com', isBusiness: false }
const MOCK_USER = { id: 'user-123', email: 'test@example.com', phone: '1', first_name: 'Test', last_name: 'User' }

// Three boxes of 10 at €2 a piece: GET /api/cart and the cart's POST say €60.
const BOXES = {
  product_id: 'prod-1',
  variant_id: null,
  sub_variant_id: null,
  quantity: '3',
  buy_mode: 'box',
  buy_unit: 'box',
  unit_factor: '10.000000',
  price_at_addition: '20.00',
  products: {
    id: 'prod-1',
    name: 'Nails',
    sku: null,
    base_price: '2.00',
    price_ex_gst: null,
    gst_percentage: null,
    hsn_code: null,
    stock_status: 'in_stock',
    inventory_quantity: 100,
  },
  variant: null,
  sub_variant: null,
}

// 2.5 m at ¥333 a metre: ¥832.5, charged ¥833.
const METRES = {
  ...BOXES,
  quantity: '2.500',
  buy_mode: 'm',
  buy_unit: 'm',
  unit_factor: '1.000000',
  price_at_addition: '333',
  products: { ...BOXES.products, name: 'Rope', base_price: '333' },
}

// An order abroad needs an address for its zone.
const address = (country: string, postalCode: string, city: string) => ({ fullName: 'Anna', phone: '5551234', addressLine1: 'Street 1', city, postalCode, country })
const BERLIN = address('DE', '10117', 'Berlin')

function makeRequest(body: unknown) {
  return new Request('http://localhost/api/orders/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

// The order row RETURNING * gives back, from what the route inserted.
function placeOrderWith(line: Record<string, unknown>) {
  vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
  vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_USER).mockResolvedValueOnce(null)
  vi.mocked(db.queryMany).mockResolvedValue([line])
  let order: Record<string, unknown> | null = null
  const client = {
    query: vi.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('INSERT INTO orders')) {
        order = { id: 'order-1', order_number: 'ORD-1', status: 'pending', payment_status: 'pending', total_amount: String(params[13]), currency: params[26] }
      }
      return order ? { rows: [order], rowCount: 1 } : { rows: [], rowCount: 0 }
    }),
  }
  vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn(client))
  return client
}

const callOf = (client: any, frag: string) => client.query.mock.calls.find((c: any[]) => String(c[0]).includes(frag))

describe('POST /api/orders/create — selling units with GST off', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  afterEach(() => {
    store.region = null
  })

  it('reads the unit factor of buy_mode with the cart', async () => {
    store.region = GERMANY
    placeOrderWith(BOXES)
    await POST(makeRequest({ paymentMethod: 'bank_transfer', shippingAddress: BERLIN }) as any)
    // The first cart query refreshes the saved prices; the one with the options is the cart being ordered.
    const cartSql = vi.mocked(db.queryMany).mock.calls.map(c => String(c[0])).find(sql => sql.includes('AS sub_variant'))
    expect(cartSql).toContain('AS unit_factor')
    expect(cartSql).toContain('pu.unit = ci.buy_mode')
  })

  it('charges €60 in the order, its line and its payment for three boxes of 10 at €2', async () => {
    store.region = GERMANY
    const client = placeOrderWith(BOXES)
    const res = await POST(makeRequest({ paymentMethod: 'bank_transfer', shippingAddress: BERLIN }) as any)
    expect(res.status).toBe(200)

    const order = callOf(client, 'INSERT INTO orders')[1]
    expect(order[8]).toBe(60) // subtotal
    expect(order[13]).toBe(60) // total
    expect(order[26]).toBe('EUR')

    const item = callOf(client, 'INSERT INTO order_items')[1]
    expect(item[8]).toBe(20) // one box
    expect(item[9]).toBe(60)

    expect(Number(callOf(client, 'INSERT INTO payments')[1][2])).toBe(60)
  })

  it('charges whole yen for 2.5 m at ¥333', async () => {
    store.region = JAPAN
    const client = placeOrderWith(METRES)
    const res = await POST(makeRequest({ paymentMethod: 'cod', shippingAddress: address('JP', '100-0001', 'Tokyo') }) as any)
    expect(res.status).toBe(200)

    const order = callOf(client, 'INSERT INTO orders')[1]
    expect(order[8]).toBe(833)
    expect(order[13]).toBe(833)
    expect(order[26]).toBe('JPY')

    const item = callOf(client, 'INSERT INTO order_items')[1]
    expect(item[8]).toBe(333)
    expect(item[9]).toBe(833)
  })
})
