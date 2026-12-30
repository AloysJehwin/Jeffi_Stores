import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAnyUser: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  query: vi.fn(),
}))
vi.mock('@/lib/orders/order-commit', () => ({
  cartLineAddons: vi.fn(async (items: any[]) => (items ?? []).map(() => [])),
  buyNowAddons: vi.fn(async () => []),
  loadActiveCart: vi.fn(),
  cartSubtotal: vi.fn().mockReturnValue(500),
  cartTaxAmount: vi.fn().mockReturnValue(45),
  cartItemsForHash: vi.fn().mockReturnValue([]),
  validateCouponForUser: vi.fn().mockResolvedValue({ ok: false }),
  loadAddress: vi.fn(),
  getMinOrderAmount: vi.fn().mockResolvedValue(0),
  findExistingUnpaidRazorpayOrder: vi.fn().mockResolvedValue(null),
  resolveBuyNowItem: vi.fn(),
  quoteShipping: vi.fn().mockResolvedValue(0),
}))
vi.mock('@/lib/orders/order-draft', () => ({
  signDraftToken: vi.fn().mockResolvedValue('signed-draft-token'),
  hashCartItems: vi.fn().mockReturnValue('hash-abc'),
}))
vi.mock('@/lib/orders/checkout-intent', () => ({
  verifyIntent: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/catalog/business-discount', () => ({
  getBusinessDiscountMap: vi.fn().mockResolvedValue({}),
}))
vi.mock('@/lib/orders/cart-limit', () => ({ cartFullFor: vi.fn(async () => null), cartLimitError: vi.fn(async () => null) }))
vi.mock('@/lib/orders/cart-prices', () => ({ refreshCartPrices: vi.fn() }))
vi.mock('@/lib/shared/validate', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/shared/validate')>()
  return { ...actual }
})
// India unless a test sets a store abroad; a plain function, so clearAllMocks leaves it alone.
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
// The reader's language: English unless a test sets another.
const intl = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('next-intl/server', async () => ({
  ...(await import('../../../../../infra/shared/store-core/tests/helpers/next-intl')).server,
  getLocale: async () => intl.locale,
}))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})

import { POST } from '@storefront/app/api/(public)/orders/draft/route'
import * as jwt from '@/lib/auth/jwt'
import { query } from '@/lib/shared/db'
import * as orderCommit from '@/lib/orders/order-commit'
import * as orderDraft from '@/lib/orders/order-draft'
import * as checkoutIntent from '@/lib/orders/checkout-intent'
import { defaultsForCountry } from '@/lib/region/store-region'
import { ShippingRefused } from '@/lib/shipping/zones'

const USER = { userId: 'user-1' }

const MOCK_ADDRESS = {
  id: 'addr-1',
  postal_code: '400001',
  city: 'Mumbai',
  state: 'Maharashtra',
}

const MOCK_CART = [
  {
    product_id: 'prod-1',
    variant_id: null,
    sub_variant_id: null,
    buy_mode: 'unit',
    quantity: 2,
    price_at_addition: '500',
  },
]

const VALID_BODY = {
  addressId: '550e8400-e29b-41d4-a716-446655440001',
  mode: 'cart',
}

function makeRequest(body: unknown = VALID_BODY, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/orders/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

describe('POST /api/orders/draft', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(orderCommit.loadActiveCart).mockResolvedValue(MOCK_CART as any)
    vi.mocked(orderCommit.loadAddress).mockResolvedValue(MOCK_ADDRESS as any)
    vi.mocked(orderCommit.findExistingUnpaidRazorpayOrder).mockResolvedValue(null)
    vi.mocked(orderCommit.cartSubtotal).mockReturnValue(500)
  })

  it('returns 401 when not authenticated', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(401)
  })

  it('returns 400 for invalid intent token', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(checkoutIntent.verifyIntent).mockResolvedValue(null)
    const res = await POST(makeRequest({ ...VALID_BODY, intent: 'bad-intent' }) as any)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Invalid or expired intent/i)
  })

  it('returns 404 when address not found', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.loadAddress).mockResolvedValue(null as any)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toMatch(/Address not found/i)
  })

  it('returns 409 when existing unpaid razorpay order found', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.findExistingUnpaidRazorpayOrder).mockResolvedValue({
      id: 'existing-order',
      order_number: 'ORD-001',
    } as any)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(409)
    const body = await res.json()
    expect(body.existingOrderId).toBe('existing-order')
  })

  it('returns 400 when cart is empty', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.loadActiveCart).mockResolvedValue([])
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Cart is empty/i)
  })

  it('creates draft token successfully for cart mode', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.draftToken).toBe('signed-draft-token')
    expect(body.total).toBeDefined()
    expect(body.subtotal).toBe(500)
    expect(orderDraft.signDraftToken).toHaveBeenCalled()
  })

  it('saves the language of the page, which the order paid later has no page for', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    await POST(makeRequest() as any)
    expect(query).not.toHaveBeenCalled()
    expect((await POST(makeRequest(VALID_BODY, { 'x-jeffi-locale': 'de' }) as any)).status).toBe(200)
    expect(query).toHaveBeenCalledWith(expect.stringMatching(/SET preferred_locale = \$2 WHERE id = \$1 AND preferred_locale IS NULL/), ['user-1', 'de'])
  })

  it('all-digital cart: quotes shipping 0 without calling the carrier', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.loadActiveCart).mockResolvedValue([
      { ...MOCK_CART[0], products: { is_digital: true } },
    ] as any)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(200)
    expect((await res.json()).shippingAmount).toBe(0)
    expect(orderCommit.quoteShipping).not.toHaveBeenCalled()
  })

  it('mixed cart: quotes only the physical lines on the physical subtotal', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.loadActiveCart).mockResolvedValue([
      { ...MOCK_CART[0], products: { is_digital: true } },
      { ...MOCK_CART[0], product_id: 'prod-2', products: { is_digital: false } },
    ] as any)
    vi.mocked(orderCommit.cartSubtotal).mockImplementation((items: any[]) => items.length * 100)
    vi.mocked(orderCommit.quoteShipping).mockResolvedValue({ shipping: 40, codFee: 0 })
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(200)
    expect(orderCommit.quoteShipping).toHaveBeenCalledWith(
      expect.objectContaining({ items: [expect.objectContaining({ productId: 'prod-2' })], subtotal: 100 })
    )
  })

  it('returns 400 for buyNow mode without item details', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    const res = await POST(makeRequest({ ...VALID_BODY, mode: 'buyNow' }) as any)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Item details are required/i)
  })

  it('creates draft token for buyNow mode with item', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.resolveBuyNowItem).mockResolvedValue({
      ok: true,
      item: { productId: 'prod-1', variantId: null, subVariantId: null, qty: 1, price: 500 },
    } as any)
    const res = await POST(
      makeRequest({
        ...VALID_BODY,
        mode: 'buyNow',
        item: { productId: '550e8400-e29b-41d4-a716-446655440001', qty: 1 },
      }) as any
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.draftToken).toBe('signed-draft-token')
  })

  it('returns 400 when buyNow item resolution fails', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.resolveBuyNowItem).mockResolvedValue({
      ok: false,
      error: 'Product not available',
    } as any)
    const res = await POST(
      makeRequest({
        ...VALID_BODY,
        mode: 'buyNow',
        item: { productId: '550e8400-e29b-41d4-a716-446655440001', qty: 1 },
      }) as any
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('Product not available')
  })

  it('returns 400 below minimum order amount', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.cartSubtotal).mockReturnValue(50)
    vi.mocked(orderCommit.getMinOrderAmount).mockResolvedValue(100)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/Minimum order value/i)
  })

  it('applies coupon discount when valid', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.validateCouponForUser).mockResolvedValue({ ok: true, appliedDiscount: 50 } as any)
    const res = await POST(makeRequest({ ...VALID_BODY, couponId: 'coupon-1' }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.appliedDiscount).toBe(50)
  })

  it('returns 403 when cart intent does not belong to user', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(checkoutIntent.verifyIntent).mockResolvedValue({
      mode: 'cart',
      userId: 'other-user',
    } as any)
    const res = await POST(makeRequest({ ...VALID_BODY, intent: 'some-intent' }) as any)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/does not belong to this user/i)
  })
})

describe('POST /api/orders/draft — shipping zones abroad', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(orderCommit.loadActiveCart).mockResolvedValue(MOCK_CART as any)
    vi.mocked(orderCommit.loadAddress).mockResolvedValue(MOCK_ADDRESS as any)
    vi.mocked(orderCommit.findExistingUnpaidRazorpayOrder).mockResolvedValue(null)
    vi.mocked(orderCommit.cartSubtotal).mockReturnValue(500)
    vi.mocked(orderCommit.quoteShipping).mockResolvedValue({ shipping: 0, codFee: 0 })
  })
  afterEach(() => {
    store.region = null
    intl.locale = 'en'
  })

  it("writes the store's smallest order the reader's way", async () => {
    store.region = GERMANY
    intl.locale = 'de'
    vi.mocked(orderCommit.cartSubtotal).mockReturnValue(21.8)
    vi.mocked(orderCommit.getMinOrderAmount).mockResolvedValueOnce(49.95)
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/49,95\s€/)
  })

  it('refuses an address the zones do not take before any payment, where India drafts it', async () => {
    expect((await POST(makeRequest() as any)).status).toBe(200)

    store.region = GERMANY
    vi.mocked(orderCommit.loadAddress).mockResolvedValue({ id: 'addr-us', postal_code: '94105', city: 'San Francisco', state: 'CA', country_code: 'US' } as any)
    vi.mocked(orderCommit.quoteShipping).mockRejectedValue(new ShippingRefused('country'))
    vi.mocked(orderDraft.signDraftToken).mockClear()
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(422)
    const body = await res.json()
    expect(body.unserviceable).toBe(true)
    expect(body.error).not.toMatch(/pincode/i)
    expect(orderCommit.quoteShipping).toHaveBeenLastCalledWith(expect.objectContaining({ destinationPin: '94105', country: 'US' }))
    expect(orderDraft.signDraftToken).not.toHaveBeenCalled()
  })

  it('quotes an address without a postcode abroad, where India skips the quote', async () => {
    vi.mocked(orderCommit.loadAddress).mockResolvedValue({ ...MOCK_ADDRESS, postal_code: '' } as any)
    expect((await POST(makeRequest() as any)).status).toBe(200)
    expect(orderCommit.quoteShipping).not.toHaveBeenCalled()

    store.region = GERMANY
    vi.mocked(orderCommit.loadAddress).mockResolvedValue({ id: 'addr-hk', postal_code: '', city: 'Hong Kong', state: '', country_code: 'HK' } as any)
    vi.mocked(orderCommit.quoteShipping).mockResolvedValue({ shipping: 29.9, codFee: 0 })
    const res = await POST(makeRequest() as any)
    expect(res.status).toBe(200)
    expect((await res.json()).shippingAmount).toBe(29.9)
    expect(orderCommit.quoteShipping).toHaveBeenCalledWith(expect.objectContaining({ destinationPin: '', country: 'HK' }))
  })
})
