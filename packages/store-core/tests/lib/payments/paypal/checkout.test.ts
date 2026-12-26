import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(async () => ({ country: 'Germany', state: null })) }))
vi.mock('@/lib/orders/order-draft', async importOriginal => ({ ...(await importOriginal<any>()), verifyDraftToken: vi.fn(), hashCartItems: vi.fn(() => 'H') }))
vi.mock('@/lib/orders/order-commit', async importOriginal => ({
  ...(await importOriginal<any>()),
  loadActiveCart: vi.fn(),
  cartSubtotal: vi.fn(() => 100),
  cartItemsForHash: vi.fn((c: unknown) => c),
  validateCouponForUser: vi.fn(async () => ({ ok: true, appliedDiscount: 10 })),
  cartLineAddons: vi.fn(async (c: unknown[]) => c.map(() => [])),
  buyNowAddons: vi.fn(async () => []),
}))
vi.mock('@/lib/orders/cart-line-price', async importOriginal => ({ ...(await importOriginal<any>()), cartLineTotal: vi.fn(() => 100) }))
vi.mock('@/lib/orders/placement', async importOriginal => ({ ...(await importOriginal<any>()), checkoutStockError: vi.fn(async () => null) }))
vi.mock('@/lib/orders/cart-limit', async importOriginal => ({ ...(await importOriginal<any>()), cartLimitError: vi.fn(async () => null) }))
vi.mock('@/lib/catalog/site-controls', async importOriginal => ({ ...(await importOriginal<any>()), getFeatureFlags: vi.fn(async () => ({ gstEnabled: false })) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => ({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false })) }))
vi.mock('@/lib/tax/order-tax', async importOriginal => ({ ...(await importOriginal<any>()), taxPreview: vi.fn(async () => ({ lines: [], added: 17.1, included: false })) }))
vi.mock('@/lib/catalog/brand', async importOriginal => ({ ...(await importOriginal<any>()), currentBrandNameAsync: vi.fn(async () => 'Berlin Shop') }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<any>()), resolveTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'berlin' })) }))
vi.mock('@/lib/payments/paypal/client', async importOriginal => ({
  ...(await importOriginal<any>()),
  createPaypalOrder: vi.fn(async () => ({ id: 'PPORDER1', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=PPORDER1' }] })),
}))

import { startPaypalCheckout, orderRequestId } from '@/lib/payments/paypal/checkout'
import { verifyDraftToken } from '@/lib/orders/order-draft'
import { loadActiveCart } from '@/lib/orders/order-commit'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { createPaypalOrder } from '@/lib/payments/paypal/client'
import { query } from '@/lib/shared/db'

const draft = { userId: 'u1', mode: 'cart', addressId: 'a1', couponId: 'c1', shippingAmount: 5, codFeeAmount: 0, cartHash: 'H', cartItemIds: null, buyNowItem: null, notes: null, paymentMethod: 'razorpay', businessDiscountAmount: 0 } as any
const account = { tenantId: 't1', creds: { clientId: 'cid', secret: 's', mode: 'sandbox' as const }, webhookId: 'WH-1', mode: 'sandbox' as const }
const start = () =>
  startPaypalCheckout({ account, draftToken: 'tok', userId: 'u1', origin: 'https://berlin.example.com', ordersPath: '/account/orders', cancelPath: '/checkout/review?x=1', locale: 'de', country: 'DE' })
const region = (country: string, currency: string) => ({ country, currency, isIndia: false }) as any

describe('PayPal checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifyDraftToken).mockResolvedValue(draft)
    vi.mocked(loadActiveCart).mockResolvedValue([{ product_id: 'p1', quantity: 1, products: { name: 'Mug' } }] as any)
  })

  it('asks PayPal for the server total in euros, and records the intent under the PayPal order', async () => {
    const r = await start()
    expect(r).toEqual({ ok: true, url: 'https://www.sandbox.paypal.com/checkoutnow?token=PPORDER1', orderId: 'PPORDER1' })
    const [, input, requestId] = vi.mocked(createPaypalOrder).mock.calls[0]
    // 100 - 10 coupon + 5 shipping + 17.10 tax
    expect(input).toMatchObject({ value: '112.10', currency: 'EUR', brandName: 'Berlin Shop', locale: 'de-DE', customId: 'jeffi:berlin', cancelUrl: 'https://berlin.example.com/checkout/review?x=1' })
    expect(input.returnUrl).toMatch(/^https:\/\/berlin\.example\.com\/api\/paypal\/return\?to=%2Faccount%2Forders&back=/)
    expect(requestId).toBe(orderRequestId('tok'))
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['PPORDER1', 'tok', 'u1', 11210, 'EUR'])
  })

  it('sends yen whole', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(region('JP', 'JPY'))
    await start()
    expect(vi.mocked(createPaypalOrder).mock.calls[0][1]).toMatchObject({ currency: 'JPY', value: expect.stringMatching(/^\d+$/) })
  })

  it('refuses a forint total that is not whole, never rounding it', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(region('HU', 'HUF'))
    expect(await start()).toEqual({ ok: false, status: 400, code: 'not_whole' })
    expect(createPaypalOrder).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
  })

  it('refuses a currency PayPal does not take', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue(region('AE', 'AED'))
    expect(await start()).toEqual({ ok: false, status: 400, code: 'currency' })
    expect(createPaypalOrder).not.toHaveBeenCalled()
  })
})
