import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (k: string) => k) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/payments/stripe/account', () => ({ stripeOffered: vi.fn(), currentStripeAccount: vi.fn() }))
vi.mock('@/lib/payments/stripe/checkout', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/payments/stripe/checkout')>()),
  startStripeCheckout: vi.fn(),
}))

import { GET as status } from '@storefront/app/api/(public)/stripe/status/route'
import { POST as checkout } from '@storefront/app/api/(public)/stripe/checkout/route'
import { GET as back } from '@storefront/app/api/(public)/stripe/return/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { stripeOffered, currentStripeAccount } from '@/lib/payments/stripe/account'
import { startStripeCheckout } from '@/lib/payments/stripe/checkout'

const account = { tenantId: 't1', key: 'rk_test_x', webhookSecret: 'whsec_x', mode: 'test' as const }
// The pod sees its own address; the edge names the host the shopper is on.
const at = (host: string) => ({ 'x-forwarded-host': host, 'x-forwarded-proto': 'https' })
const post = (body: unknown) => new NextRequest('http://pod:3000/api/stripe/checkout', { method: 'POST', headers: at('berlin.business.example.com'), body: JSON.stringify(body) })

describe('stripe routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(stripeOffered).mockResolvedValue(true)
    vi.mocked(currentStripeAccount).mockResolvedValue(account)
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as any)
  })

  it('answers 404 everywhere while Stripe is not offered', async () => {
    vi.mocked(stripeOffered).mockResolvedValue(false)
    vi.mocked(currentStripeAccount).mockResolvedValue(null)
    expect((await status()).status).toBe(404)
    expect((await checkout(post({ draftToken: 'd' }))).status).toBe(404)
    expect((await back(new NextRequest('http://localhost/api/stripe/return?session_id=cs_test_1'))).status).toBe(404)
  })

  it('says whether the store is connected', async () => {
    expect(await (await status()).json()).toEqual({ available: true })
  })

  it('needs a signed-in shopper and returns Stripe’s page', async () => {
    vi.mocked(authenticateAnyUser).mockResolvedValueOnce(null as any)
    expect((await checkout(post({ draftToken: 'd' }))).status).toBe(401)
    vi.mocked(queryOne).mockResolvedValueOnce({ email: 'a@b.de' })
    vi.mocked(startStripeCheckout).mockResolvedValueOnce({ ok: true, url: 'https://checkout.stripe.com/c/pay/cs_test_1', sessionId: 'cs_test_1' })
    const res = await checkout(post({ draftToken: 'd', ordersPath: '/de/orders' }))
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' })
    expect(vi.mocked(startStripeCheckout).mock.calls[0][0]).toMatchObject({ account, userId: 'u1', email: 'a@b.de', ordersPath: '/de/orders', origin: 'https://berlin.business.example.com' })
  })

  it('passes a refused draft on, with its code', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    vi.mocked(startStripeCheckout).mockResolvedValueOnce({ ok: false, status: 409, code: 'cart_changed' })
    const res = await checkout(post({ draftToken: 'd' }))
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('cart_changed')
  })

  it('opens the order the webhook made, and never redirects off the store', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ order_id: 'o1' })
    const res = await back(new NextRequest('http://pod:3000/api/stripe/return?session_id=cs_test_1&to=%2Fde%2Forders', { headers: at('berlin.example.com') }))
    expect(res.headers.get('location')).toBe('https://berlin.example.com/de/orders/o1')
    const evil = await back(new NextRequest('http://pod:3000/api/stripe/return?session_id=bad&to=%2F%2Fevil.com', { headers: at('berlin.example.com') }))
    expect(evil.headers.get('location')).toBe('https://berlin.example.com/account/orders')
  })

  it('comes back to the business portal or the own domain the shopper paid from', async () => {
    for (const host of ['berlin.business.example.com', 'werkzeug.de']) {
      vi.mocked(queryOne).mockResolvedValueOnce({ order_id: 'o1' })
      const res = await back(new NextRequest('http://pod:3000/api/stripe/return?session_id=cs_test_1&to=%2Faccount%2Forders', { headers: at(host) }))
      expect(res.headers.get('location')).toBe(`https://${host}/account/orders/o1`)
    }
  })
})
