import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(async () => ({ country: 'Germany', state: null })) }))
vi.mock('@/lib/orders/order-draft', () => ({ verifyDraftToken: vi.fn(), hashCartItems: vi.fn(() => 'H') }))
vi.mock('@/lib/orders/order-commit', () => ({
  loadActiveCart: vi.fn(),
  cartSubtotal: vi.fn(() => 100),
  cartItemsForHash: vi.fn((c: unknown) => c),
  validateCouponForUser: vi.fn(async () => ({ ok: true, appliedDiscount: 10 })),
  cartLineAddons: vi.fn(async (c: unknown[]) => c.map(() => [])),
  buyNowAddons: vi.fn(async () => []),
}))
vi.mock('@/lib/orders/cart-line-price', () => ({ cartLineTotal: vi.fn(() => 100) }))
vi.mock('@/lib/orders/placement', () => ({ checkoutStockError: vi.fn(async () => null) }))
vi.mock('@/lib/orders/cart-limit', () => ({ cartLimitError: vi.fn(async () => null) }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: vi.fn(async () => ({ gstEnabled: false })) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => ({ country: 'DE', currency: 'EUR', isIndia: false })) }))
vi.mock('@/lib/tax/order-tax', () => ({ taxPreview: vi.fn(async () => ({ lines: [], added: 17.1, included: false })) }))
vi.mock('@/lib/catalog/brand', () => ({ currentBrandNameAsync: vi.fn(async () => 'Berlin Shop') }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'berlin' })) }))
vi.mock('@/lib/payments/stripe/client', () => ({ createCheckoutSession: vi.fn(async () => ({ id: 'cs_test_1', url: 'https://checkout.stripe.com/x' })) }))

import { draftCharge, startStripeCheckout, safeReturnPath } from '@/lib/payments/stripe/checkout'
import { verifyDraftToken } from '@/lib/orders/order-draft'
import { loadActiveCart } from '@/lib/orders/order-commit'
import { checkoutStockError } from '@/lib/orders/placement'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { createCheckoutSession } from '@/lib/payments/stripe/client'
import { query } from '@/lib/shared/db'

const draft = { userId: 'u1', mode: 'cart', addressId: 'a1', couponId: 'c1', shippingAmount: 5, codFeeAmount: 0, cartHash: 'H', cartItemIds: null, buyNowItem: null, notes: null, paymentMethod: 'razorpay', businessDiscountAmount: 0 } as any

describe('Stripe checkout amount', () => {
  beforeEach(() => {
    vi.mocked(loadActiveCart).mockResolvedValue([{ product_id: 'p1', quantity: 1, products: { name: 'Mug' } }] as any)
  })

  it('charges the total plus the tax that comes on top, in cents', async () => {
    // 100 - 10 coupon + 5 shipping + 17.10 tax
    expect(await draftCharge(draft, 'u1')).toEqual({ ok: true, amount: 112.1, amountMinor: 11210, currency: 'EUR' })
  })

  it('charges yen whole', async () => {
    vi.mocked(getStoreRegion).mockResolvedValueOnce({ country: 'JP', currency: 'JPY', isIndia: false } as any)
    const r = await draftCharge(draft, 'u1')
    expect(r).toMatchObject({ ok: true, currency: 'JPY', amountMinor: 112 })
  })

  it('refuses another shopper’s draft and stock it can’t fill', async () => {
    expect(await draftCharge(draft, 'u2')).toMatchObject({ ok: false, status: 403 })
    vi.mocked(checkoutStockError).mockResolvedValueOnce('Mug is out of stock')
    expect(await draftCharge(draft, 'u1')).toMatchObject({ ok: false, code: 'stock' })
  })

  it('opens a session and remembers the intent in the store currency', async () => {
    vi.mocked(verifyDraftToken).mockResolvedValueOnce(draft)
    const r = await startStripeCheckout({ account: { tenantId: 't1', key: 'rk_test_x', webhookSecret: 'w', mode: 'test' }, draftToken: 'tok', userId: 'u1', origin: 'https://berlin.business.example.com', ordersPath: '/orders', cancelPath: '//evil' })
    expect(r).toMatchObject({ ok: true, sessionId: 'cs_test_1' })
    const input = vi.mocked(createCheckoutSession).mock.calls[0][1]
    expect(input).toMatchObject({ amountMinor: 11210, currency: 'EUR', cancelUrl: 'https://berlin.business.example.com/cart' })
    expect(input.successUrl).toBe('https://berlin.business.example.com/api/stripe/return?session_id={CHECKOUT_SESSION_ID}&to=%2Forders')
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['cs_test_1', 'tok', 'u1', 11210, 'EUR'])
  })

  it('keeps return paths on the store', () => {
    expect(safeReturnPath('/de/orders', '/x')).toBe('/de/orders')
    expect(safeReturnPath('https://evil.com', '/x')).toBe('/x')
    expect(safeReturnPath('//evil.com', '/x')).toBe('/x')
  })
})
