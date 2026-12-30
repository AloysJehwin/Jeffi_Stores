import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// A store abroad has no courier account, so its shipping zones alone decide whether an address is delivered to, and
// their price is final. India keeps its carrier gate and its fallback to the amount the browser showed. The gate is the
// real one: only the zones, the carrier and the quote are stand-ins.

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
vi.mock('@/lib/orders/order-commit', () => ({ quoteShipping: vi.fn(), validateCouponForUser: vi.fn() }))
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
const h = vi.hoisted(() => ({ zones: vi.fn(), provider: vi.fn() }))
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: h.zones }))
vi.mock('@/lib/shipping/providers', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shipping/providers')>()),
  defaultProvider: h.provider,
}))
vi.mock('@/lib/shipping/delhivery', () => ({ checkPincodeServiceability: vi.fn() }))
vi.mock('@/lib/shipping/edd', () => ({ computeEdd: vi.fn().mockReturnValue('2026-09-30') }))
vi.mock('@/lib/shipping/edd-resolve', () => ({ resolveCheckoutEdd: vi.fn().mockResolvedValue('2026-09-30') }))
vi.mock('@/lib/orders/placement', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/orders/placement')>()),
  checkoutStockError: vi.fn().mockResolvedValue(null),
}))

// The reader's language: English unless a test sets another.
const intl = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl/server', async () => ({
  ...(await import('../../../../../infra/shared/store-core/tests/helpers/next-intl')).server,
  getLocale: async () => intl.locale,
}))

// A plain function, so clearAllMocks leaves it alone; each test sets the store.
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))

import { POST } from '@storefront/app/api/(public)/orders/create/route'
import * as db from '@/lib/shared/db'
import * as jwt from '@/lib/auth/jwt'
import { sendOrderConfirmationEmail } from '@/lib/email'
import { quoteShipping } from '@/lib/orders/order-commit'
import { checkPincodeServiceability } from '@/lib/shipping/delhivery'
import { resolveCheckoutEdd } from '@/lib/shipping/edd-resolve'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { ShippingRefused, zoneFromRow } from '@/lib/shipping/zones'

const INDIA = { ...INDIA_REGION }
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

// Without a courier account a store abroad gets the manual carrier, which serves nothing: it must never be asked.
const MANUAL = { id: 'manual', serviceability: vi.fn(async () => ({ serviceable: false, pickup: false, cod: false, prepaid: false })) }
const ZONES = [
  zoneFromRow({ id: 'de', name: 'Germany', countries: ['DE'], sort_order: 0, base_rate: '4.90' }),
  zoneFromRow({ id: 'uk', name: 'UK', countries: ['GB'], sort_order: 1, base_rate: '14.90' }),
]

const AUTH_USER = { userId: 'user-123', email: 'test@example.com', isBusiness: false }
const MOCK_USER = { id: 'user-123', email: 'test@example.com', phone: '1', first_name: 'Test', last_name: 'User' }
const LINE = {
  product_id: 'prod-1',
  variant_id: null,
  sub_variant_id: null,
  quantity: '2',
  buy_mode: 'unit',
  buy_unit: null,
  unit_factor: '1.000000',
  price_at_addition: '20.00',
  products: {
    id: 'prod-1',
    name: 'Lamp',
    sku: null,
    base_price: '20.00',
    price_ex_gst: null,
    gst_percentage: null,
    hsn_code: null,
    stock_status: 'in_stock',
    inventory_quantity: 100,
  },
  variant: null,
  sub_variant: null,
}

const address = (over: Record<string, unknown>) => ({ fullName: 'Anna', phone: '5551234', addressLine1: 'Street 1', city: 'City', state: '', ...over })
const IN_ADDRESS = address({ postalCode: '110001', country: 'India', state: 'Delhi' })
const DE_ADDRESS = address({ postalCode: '10117', country: 'DE', city: 'Berlin' })
const US_ADDRESS = address({ postalCode: '94105', country: 'US', city: 'San Francisco', state: 'CA' })
const FR_ADDRESS = address({ postalCode: '75001', country: 'FR', city: 'Paris' })
const HK_ADDRESS = address({ postalCode: '', country: 'HK', city: 'Hong Kong' })

function makeRequest(shippingAddress: unknown, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/orders/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    // The browser showed 9.90 for delivery.
    body: JSON.stringify({ paymentMethod: 'bank_transfer', shippingAddress, shippingAmount: 9.9 }),
  })
}

function placeOrder(user: Record<string, unknown> = MOCK_USER, gst_number = '') {
  vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
  vi.mocked(db.queryOne).mockResolvedValueOnce(user).mockResolvedValueOnce(null)
  vi.mocked(db.queryMany).mockResolvedValue([LINE])
  // The order row RETURNING * gives back, and every insert after it; the new address before it.
  let order: Record<string, unknown> | null = null
  const client = {
    query: vi.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('INSERT INTO addresses')) return { rows: [{ id: 'addr-1' }], rowCount: 1 }
      if (sql.includes('INSERT INTO orders')) {
        order = { id: 'order-1', order_number: 'ORD-1', status: 'pending', payment_status: 'pending', total_amount: String(params[13]), currency: params[26] }
      }
      if (sql.includes('SELECT bp.gst_number')) return { rows: [{ gst_number }], rowCount: 1 }
      return order ? { rows: [order], rowCount: 1 } : { rows: [], rowCount: 0 }
    }),
  }
  vi.mocked(db.withTransaction).mockImplementation(async (fn: any) => fn(client))
  return client
}

const orderParams = (client: any) => client.query.mock.calls.find((c: any[]) => String(c[0]).includes('INSERT INTO orders'))?.[1]
const asIndia = () => {
  store.region = INDIA
  h.provider.mockResolvedValue({ id: 'delhivery' })
}
const asGermany = () => {
  store.region = GERMANY
  h.provider.mockResolvedValue(MANUAL)
}

describe('POST /api/orders/create — shipping zones abroad', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.zones.mockResolvedValue(ZONES)
    vi.mocked(checkPincodeServiceability).mockResolvedValue({ serviceable: true, pickup: true, cod: true, prepaid: true })
    vi.mocked(quoteShipping).mockResolvedValue({ shipping: 0, codFee: 0 })
    vi.mocked(resolveCheckoutEdd).mockResolvedValue('2026-09-30')
  })
  afterEach(() => {
    store.region = null
    intl.locale = 'en'
  })

  it("writes the store's smallest order the reader's way", async () => {
    asGermany()
    intl.locale = 'de'
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(AUTH_USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(MOCK_USER).mockResolvedValueOnce({ value: '49.95' })
    vi.mocked(db.queryMany).mockResolvedValue([LINE])
    const res = await POST(makeRequest(DE_ADDRESS) as any)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/49,95\s€/)
  })

  it('accepts a German address with no courier account, and a zone price of 0 is final where India falls back', async () => {
    asIndia()
    let client = placeOrder()
    let res = await POST(makeRequest(IN_ADDRESS) as any)
    expect(res.status).toBe(200)
    expect(orderParams(client)[12]).toBe(9.9)

    asGermany()
    client = placeOrder()
    res = await POST(makeRequest(DE_ADDRESS) as any)
    expect(res.status).toBe(200)
    expect(orderParams(client)[12]).toBe(0)
    expect(orderParams(client)[26]).toBe('EUR')
    expect(MANUAL.serviceability).not.toHaveBeenCalled()
    expect(quoteShipping).toHaveBeenLastCalledWith(expect.objectContaining({ destinationPin: '10117', country: 'DE' }))
  })

  it('saves the language of the page on an account with none before the first mail goes out', async () => {
    const saved = () => vi.mocked(db.query).mock.calls.findIndex(c => String(c[0]).includes('SET preferred_locale'))
    asGermany()
    placeOrder()
    expect((await POST(makeRequest(DE_ADDRESS) as any)).status).toBe(200)
    expect(saved()).toBe(-1)

    vi.mocked(sendOrderConfirmationEmail).mockClear()
    placeOrder()
    expect((await POST(makeRequest(DE_ADDRESS, { 'x-jeffi-locale': 'de' }) as any)).status).toBe(200)
    expect(vi.mocked(db.query).mock.calls[saved()]).toEqual([expect.stringContaining('AND preferred_locale IS NULL'), ['user-123', 'de']])
    await vi.waitFor(() => expect(sendOrderConfirmationEmail).toHaveBeenCalled())
    expect(vi.mocked(db.query).mock.invocationCallOrder[saved()]).toBeLessThan(vi.mocked(sendOrderConfirmationEmail).mock.invocationCallOrder[0])
  })

  it('charges the zone price abroad', async () => {
    asIndia()
    vi.mocked(quoteShipping).mockResolvedValue({ shipping: 60, codFee: 0 })
    let client = placeOrder()
    expect((await POST(makeRequest(IN_ADDRESS) as any)).status).toBe(200)
    expect(orderParams(client)[12]).toBe(60)

    asGermany()
    vi.mocked(quoteShipping).mockResolvedValue({ shipping: 4.9, codFee: 0 })
    client = placeOrder()
    expect((await POST(makeRequest(DE_ADDRESS) as any)).status).toBe(200)
    expect(orderParams(client)[12]).toBe(4.9)
  })

  it('refuses a country the store does not deliver to, with a text that does not say pincode', async () => {
    asIndia()
    vi.mocked(checkPincodeServiceability).mockResolvedValue({ serviceable: false, pickup: false, cod: false, prepaid: false })
    placeOrder()
    let res = await POST(makeRequest(IN_ADDRESS) as any)
    expect(res.status).toBe(422)
    expect((await res.json()).error).toContain('pincode')

    asGermany()
    const client = placeOrder()
    res = await POST(makeRequest(US_ADDRESS) as any)
    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.unserviceable).toBe(true)
    expect(body.error).not.toMatch(/pincode/i)
    expect(body.error).toBe("We don't deliver to this country. Please use a different delivery address.")
    expect(orderParams(client)).toBeUndefined()
    expect(quoteShipping).not.toHaveBeenCalled()
  })

  it('checks an address with no postcode against the zones abroad, where India skips the gate', async () => {
    asIndia()
    let client = placeOrder()
    expect((await POST(makeRequest({ ...IN_ADDRESS, postalCode: '' }) as any)).status).toBe(200)
    expect(checkPincodeServiceability).not.toHaveBeenCalled()
    expect(orderParams(client)[12]).toBe(9.9)

    asGermany()
    client = placeOrder()
    const res = await POST(makeRequest(HK_ADDRESS) as any)
    expect(res.status).toBe(422)
    expect((await res.json()).error).not.toMatch(/pincode/i)
    expect(orderParams(client)).toBeUndefined()
  })

  it('refuses a parcel too heavy for its zone, and fails the order when the quote fails abroad', async () => {
    asIndia()
    let client = placeOrder()
    expect((await POST(makeRequest(IN_ADDRESS) as any)).status).toBe(200)
    expect(orderParams(client)[12]).toBe(9.9)

    asGermany()
    vi.mocked(quoteShipping).mockRejectedValue(new ShippingRefused('weight'))
    client = placeOrder()
    let res = await POST(makeRequest(DE_ADDRESS) as any)
    expect(res.status).toBe(422)
    expect((await res.json()).error).toBe('This order is too heavy for us to ship to this address. Please remove some items.')

    vi.mocked(quoteShipping).mockRejectedValue(new Error('db down'))
    client = placeOrder()
    res = await POST(makeRequest(DE_ADDRESS) as any)
    expect(res.status).toBe(500)
    expect(orderParams(client)).toBeUndefined()
  })

  it("stores France's date for a French address in a German store, and India's date as before", async () => {
    vi.mocked(resolveCheckoutEdd).mockImplementation(async o => (o.country === 'FR' ? '2026-10-06' : '2026-09-30'))
    asIndia()
    let client = placeOrder()
    expect((await POST(makeRequest(IN_ADDRESS) as any)).status).toBe(200)
    expect(resolveCheckoutEdd).toHaveBeenLastCalledWith(expect.objectContaining({ pin: '110001', country: 'IN' }))
    expect(orderParams(client)[24]).toBe('2026-09-30')

    asGermany()
    h.zones.mockResolvedValue([...ZONES, zoneFromRow({ id: 'fr', name: 'France', countries: ['FR'], sort_order: 2, base_rate: '9.90' })])
    client = placeOrder()
    expect((await POST(makeRequest(FR_ADDRESS) as any)).status).toBe(200)
    expect(resolveCheckoutEdd).toHaveBeenLastCalledWith(expect.objectContaining({ pin: '75001', country: 'FR' }))
    expect(orderParams(client)[24]).toBe('2026-10-06')
  })

  it('looks up a saved address in its own country abroad, and by street, city and postcode in India', async () => {
    const lookup = (client: any) => client.query.mock.calls.find((c: any[]) => String(c[0]).includes('FROM addresses'))
    asIndia()
    let client = placeOrder()
    expect((await POST(makeRequest(IN_ADDRESS) as any)).status).toBe(200)
    expect(String(lookup(client)[0])).not.toContain('country_code')
    expect(lookup(client)[1]).toEqual(['user-123', 'Street 1', 'City', '110001'])

    asGermany()
    client = placeOrder()
    expect((await POST(makeRequest(DE_ADDRESS) as any)).status).toBe(200)
    expect(String(lookup(client)[0])).toContain('AND country_code = $5')
    expect(lookup(client)[1]).toEqual(['user-123', 'Street 1', 'Berlin', '10117', 'DE'])
  })

  it("puts a business buyer's tax ID on the order, in India only a GSTIN, and leaves a private buyer's alone", async () => {
    const taxIdStep = async (user_type: string, shippingAddress: unknown, gst_number?: string) => {
      const client = placeOrder({ ...MOCK_USER, user_type }, gst_number)
      expect((await POST(makeRequest(shippingAddress) as any)).status).toBe(200)
      return client.query.mock.calls.find((c: any[]) => String(c[0]).includes('SET buyer_gstin'))?.[1]
    }
    asIndia()
    expect(await taxIdStep('customer', IN_ADDRESS, '33AAAPS1234S1ZH')).toBeUndefined()
    expect(await taxIdStep('business', IN_ADDRESS, 'Applied for')).toBeUndefined()
    expect(await taxIdStep('business', IN_ADDRESS, ' 33aaaps1234s1zh ')).toEqual(['order-1', '33AAAPS1234S1ZH'])

    asGermany()
    expect(await taxIdStep('customer', DE_ADDRESS)).toBeUndefined()
    expect(await taxIdStep('business', DE_ADDRESS)).toEqual(['order-1'])
  })

  it('refuses an order without an address abroad, where India places it at the amount shown', async () => {
    asIndia()
    let client = placeOrder()
    expect((await POST(makeRequest(undefined) as any)).status).toBe(200)
    expect(orderParams(client)[12]).toBe(9.9)

    asGermany()
    client = placeOrder()
    const res = await POST(makeRequest(undefined) as any)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Please select a delivery address')
    expect(orderParams(client)).toBeUndefined()
  })
})
