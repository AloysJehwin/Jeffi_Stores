import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/tenant-registry', () => ({ lookupTenantContextBySlug: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/payments/paypal/account', () => ({ paypalAccountFor: vi.fn() }))
vi.mock('@/lib/payments/paypal/events', () => ({ handlePaypalEvent: vi.fn(async () => 'committed') }))
vi.mock('@/lib/payments/paypal/client', async importOriginal => ({ ...(await importOriginal<any>()), verifyPaypalWebhook: vi.fn() }))

import { POST } from '@storefront/app/api/(public)/webhooks/paypal/[tenant]/route'
import { lookupTenantContextBySlug } from '@/lib/tenant-registry'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { paypalAccountFor } from '@/lib/payments/paypal/account'
import { handlePaypalEvent } from '@/lib/payments/paypal/events'
import { verifyPaypalWebhook } from '@/lib/payments/paypal/client'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const ctx = { tenantId: 't1', slug: 'berlin', displayName: 'Berlin', plan: 'basic', infra: null }
const account = { tenantId: 't1', creds: { clientId: 'cid', secret: 's', mode: 'sandbox' }, webhookId: 'WH-1', mode: 'sandbox' }
const evt = { id: 'WH-EVT-1', event_type: 'CHECKOUT.ORDER.APPROVED', resource_type: 'checkout-order', resource: { id: 'PPO1' } }
const sigHeaders = {
  'paypal-auth-algo': 'SHA256withRSA',
  'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-1',
  'paypal-transmission-id': 'tx-1',
  'paypal-transmission-sig': 'c2ln',
  'paypal-transmission-time': '2026-12-25T10:00:00Z',
}
// Spaces kept on purpose: the body goes to PayPal exactly as received.
const raw = (body: object) => JSON.stringify(body, null, 1)
const req = (body: object, headers: Record<string, string> = sigHeaders) =>
  new Request('http://localhost/api/webhooks/paypal/berlin', { method: 'POST', headers, body: raw(body) }) as any
const params = (tenant = 'berlin') => ({ params: Promise.resolve({ tenant }) })

describe('POST /api/webhooks/paypal/[tenant]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('PAYPAL_PAYMENTS', 'sandbox')
    vi.mocked(lookupTenantContextBySlug).mockResolvedValue(ctx as any)
    vi.mocked(getStoreRegion).mockResolvedValue(GERMANY as any)
    vi.mocked(paypalAccountFor).mockResolvedValue(account as any)
    vi.mocked(verifyPaypalWebhook).mockResolvedValue(true)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('404s while the platform switch is off', async () => {
    vi.stubEnv('PAYPAL_PAYMENTS', 'off')
    expect((await POST(req(evt), params())).status).toBe(404)
    expect(verifyPaypalWebhook).not.toHaveBeenCalled()
    expect(handlePaypalEvent).not.toHaveBeenCalled()
  })

  it('asks PayPal to verify the raw body for this store\'s webhook, then handles it in the store\'s context', async () => {
    let seen: unknown = null
    vi.mocked(handlePaypalEvent).mockImplementation(async () => {
      seen = getCurrentTenant()?.tenantId
      return 'committed'
    })
    const res = await POST(req(evt), params())
    expect(res.status).toBe(200)
    const [creds, body, sig, webhookId] = vi.mocked(verifyPaypalWebhook).mock.calls[0]
    expect(creds).toEqual(account.creds)
    expect(body).toBe(raw(evt))
    expect(sig).toMatchObject({ transmissionId: 'tx-1', certUrl: sigHeaders['paypal-cert-url'] })
    expect(webhookId).toBe('WH-1')
    expect(handlePaypalEvent).toHaveBeenCalledWith(evt, { store: { tenantId: 't1', slug: 'berlin' }, account })
    expect(seen).toBe('t1')
  })

  it('refuses an event PayPal does not vouch for, or one with no signature', async () => {
    vi.mocked(verifyPaypalWebhook).mockResolvedValue(false)
    expect((await POST(req(evt), params())).status).toBe(400)
    expect((await POST(req(evt, {}), params())).status).toBe(400)
    expect(handlePaypalEvent).not.toHaveBeenCalled()
  })

  it('refuses a body that is not one JSON value before PayPal is asked about it', async () => {
    const body = `${raw(evt)},"webhook_id":"WH-OTHER"`
    const res = await POST(new Request('http://localhost/api/webhooks/paypal/berlin', { method: 'POST', headers: sigHeaders, body }) as any, params())
    expect(res.status).toBe(400)
    expect(verifyPaypalWebhook).not.toHaveBeenCalled()
  })

  it('asks PayPal to send again when it could not be asked, or when handling fails', async () => {
    vi.mocked(verifyPaypalWebhook).mockRejectedValueOnce(new Error('timeout'))
    expect((await POST(req(evt), params())).status).toBe(503)
    vi.mocked(handlePaypalEvent).mockRejectedValueOnce(new Error('db down'))
    expect((await POST(req({ ...evt, id: 'WH-EVT-2' }), params())).status).toBe(503)
  })

  it('never acts for an Indian store, a store without PayPal, or an unknown one', async () => {
    vi.mocked(getStoreRegion).mockResolvedValueOnce({ country: 'IN', isIndia: true } as any)
    expect((await POST(req(evt), params())).status).toBe(404)
    vi.mocked(paypalAccountFor).mockResolvedValueOnce(null)
    expect((await POST(req(evt), params())).status).toBe(404)
    vi.mocked(lookupTenantContextBySlug).mockResolvedValueOnce(null)
    expect((await POST(req(evt), params('nope'))).status).toBe(404)
    expect(handlePaypalEvent).not.toHaveBeenCalled()
  })
})
