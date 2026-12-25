import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (k: string) => k) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), query: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => ({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false })) }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<any>()), resolveTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'berlin' })) }))
vi.mock('@/lib/payments/paypal/account', () => ({ paypalOffered: vi.fn(), currentPaypalAccount: vi.fn() }))
vi.mock('@/lib/payments/paypal/checkout', async importOriginal => ({ ...(await importOriginal<any>()), startPaypalCheckout: vi.fn() }))
vi.mock('@/lib/payments/paypal/capture', async importOriginal => ({ ...(await importOriginal<any>()), settlePaypalOrder: vi.fn(), orderOfPaypal: vi.fn() }))

import { GET as status } from '@storefront/app/api/(public)/paypal/status/route'
import { POST as checkout } from '@storefront/app/api/(public)/paypal/checkout/route'
import { GET as back } from '@storefront/app/api/(public)/paypal/return/route'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { paypalOffered, currentPaypalAccount } from '@/lib/payments/paypal/account'
import { startPaypalCheckout } from '@/lib/payments/paypal/checkout'
import { settlePaypalOrder, orderOfPaypal } from '@/lib/payments/paypal/capture'
import { PaypalError } from '@/lib/payments/paypal/client'

const account = { tenantId: 't1', creds: { clientId: 'cid', secret: 's', mode: 'sandbox' as const }, webhookId: 'WH-1', mode: 'sandbox' as const }
const at = (host: string) => ({ 'x-forwarded-host': host, 'x-forwarded-proto': 'https' })
const post = (body: unknown) => new NextRequest('http://pod:3000/api/paypal/checkout', { method: 'POST', headers: at('berlin.example.com'), body: JSON.stringify(body) })
const ret = (qs: string) => new NextRequest(`http://pod:3000/api/paypal/return?${qs}`, { headers: at('berlin.example.com') })

describe('paypal routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(paypalOffered).mockResolvedValue(true)
    vi.mocked(currentPaypalAccount).mockResolvedValue(account)
    vi.mocked(authenticateAnyUser).mockResolvedValue({ userId: 'u1' } as any)
  })

  it('answers 404 everywhere while PayPal is not offered (switch off, or an Indian store)', async () => {
    vi.mocked(paypalOffered).mockResolvedValue(false)
    vi.mocked(currentPaypalAccount).mockResolvedValue(null)
    expect((await status()).status).toBe(404)
    expect((await checkout(post({ draftToken: 'd' }))).status).toBe(404)
    expect((await back(ret('token=PPORDER1'))).status).toBe(404)
    expect(settlePaypalOrder).not.toHaveBeenCalled()
  })

  it('says whether the store is connected', async () => {
    expect(await (await status()).json()).toEqual({ available: true })
  })

  it('opens PayPal on the host the shopper is on, and says why a total cannot be paid', async () => {
    vi.mocked(startPaypalCheckout).mockResolvedValueOnce({ ok: true, url: 'https://www.sandbox.paypal.com/checkoutnow?token=X', orderId: 'X' })
    expect(await (await checkout(post({ draftToken: 'd' }))).json()).toEqual({ url: 'https://www.sandbox.paypal.com/checkoutnow?token=X' })
    expect(vi.mocked(startPaypalCheckout).mock.calls[0][0]).toMatchObject({ origin: 'https://berlin.example.com', userId: 'u1', country: 'DE' })
    vi.mocked(startPaypalCheckout).mockResolvedValueOnce({ ok: false, status: 400, code: 'not_whole' })
    const res = await checkout(post({ draftToken: 'd' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ error: 'not_whole', code: 'not_whole' })
  })

  it('answers 502 when PayPal refuses the order', async () => {
    vi.mocked(startPaypalCheckout).mockRejectedValueOnce(new PaypalError('no', 422, 'UNPROCESSABLE_ENTITY', 'CURRENCY_NOT_SUPPORTED'))
    expect((await checkout(post({ draftToken: 'd' }))).status).toBe(502)
  })

  it('takes the payment on return and opens the order it made', async () => {
    vi.mocked(settlePaypalOrder).mockResolvedValueOnce({ kind: 'committed', orderId: 'o1' })
    const res = await back(ret('token=PPORDER1&PayerID=P1&to=%2Faccount%2Forders&back=%2Fcheckout%2Freview'))
    expect(vi.mocked(settlePaypalOrder).mock.calls[0][0]).toBe('PPORDER1')
    expect(res.headers.get('location')).toBe('https://berlin.example.com/account/orders/o1')
  })

  it('a held capture says the payment is on its way, a declined one goes back to checkout', async () => {
    vi.mocked(settlePaypalOrder).mockResolvedValueOnce({ kind: 'pending' })
    expect((await back(ret('token=PPORDER1'))).headers.get('location')).toBe('https://berlin.example.com/account/orders?payment=processing')
    vi.mocked(settlePaypalOrder).mockResolvedValueOnce({ kind: 'declined' })
    expect((await back(ret('token=PPORDER1&back=%2Fcheckout%2Freview%3Fintent%3Dt'))).headers.get('location')).toBe('https://berlin.example.com/checkout/review?intent=t&payment=declined')
  })

  it('when the webhook made the order first, opens that one', async () => {
    vi.mocked(settlePaypalOrder).mockResolvedValueOnce({ kind: 'duplicate' })
    vi.mocked(orderOfPaypal).mockResolvedValueOnce({ order_id: 'o9' })
    expect((await back(ret('token=PPORDER1'))).headers.get('location')).toBe('https://berlin.example.com/account/orders/o9')
  })

  it('never follows a return path to another site', async () => {
    vi.mocked(settlePaypalOrder).mockResolvedValueOnce({ kind: 'declined' })
    expect((await back(ret('token=PPORDER1&back=https%3A%2F%2Fevil.example'))).headers.get('location')).toBe('https://berlin.example.com/cart?payment=declined')
  })
})
