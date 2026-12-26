import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/tenant-registry', () => ({ lookupTenantContextBySlug: vi.fn() }))
vi.mock('@/lib/payments/stripe/account', () => ({ stripeAccountFor: vi.fn() }))
vi.mock('@/lib/payments/stripe/events', () => ({ handleStripeEvent: vi.fn(async () => 'committed') }))

import { POST } from '@storefront/app/api/(public)/webhooks/stripe/[tenant]/route'
import { lookupTenantContextBySlug } from '@/lib/tenant-registry'
import { stripeAccountFor } from '@/lib/payments/stripe/account'
import { handleStripeEvent } from '@/lib/payments/stripe/events'
import { signPayload } from '@/lib/payments/stripe/signature'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'

const SECRET = 'whsec_testonlysecret0000'
const ctx = { tenantId: 't1', slug: 'berlin', displayName: 'Berlin', plan: 'basic', infra: null }
const account = { tenantId: 't1', key: 'rk_test_onlyfortests00', webhookSecret: SECRET, mode: 'test' }
const evt = { id: 'evt_1', type: 'checkout.session.completed', livemode: false, data: { object: { id: 'cs_test_1' } } }

function req(body: object, secret = SECRET, header?: string) {
  const raw = JSON.stringify(body)
  const t = Math.floor(Date.now() / 1000)
  return new Request('http://localhost/api/webhooks/stripe/berlin', {
    method: 'POST',
    headers: header === '' ? {} : { 'stripe-signature': header ?? `t=${t},v1=${signPayload(raw, t, secret)}` },
    body: raw,
  }) as any
}
const params = (tenant = 'berlin') => ({ params: Promise.resolve({ tenant }) })

describe('POST /api/webhooks/stripe/[tenant]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('STRIPE_PAYMENTS', 'test')
    vi.mocked(lookupTenantContextBySlug).mockResolvedValue(ctx as any)
    vi.mocked(stripeAccountFor).mockResolvedValue(account as any)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('404s while the platform switch is off', async () => {
    vi.stubEnv('STRIPE_PAYMENTS', 'off')
    const res = await POST(req(evt), params())
    expect(res.status).toBe(404)
    expect(handleStripeEvent).not.toHaveBeenCalled()
  })

  it('checks the signature with the store secret and handles the event in its context', async () => {
    let seen: unknown = null
    vi.mocked(handleStripeEvent).mockImplementation(async () => {
      seen = getCurrentTenant()?.tenantId
      return 'committed'
    })
    const res = await POST(req(evt), params())
    expect(res.status).toBe(200)
    expect(stripeAccountFor).toHaveBeenCalledWith('t1')
    expect(handleStripeEvent).toHaveBeenCalledWith(evt, { store: { tenantId: 't1', slug: 'berlin' }, account })
    expect(seen).toBe('t1')
  })

  it('refuses a body signed with another secret, or with no signature', async () => {
    expect((await POST(req(evt, 'whsec_someoneelse000000'), params())).status).toBe(400)
    expect((await POST(req(evt, SECRET, ''), params())).status).toBe(400)
    expect(handleStripeEvent).not.toHaveBeenCalled()
  })

  it('refuses a stale signature', async () => {
    const raw = JSON.stringify(evt)
    const t = Math.floor(Date.now() / 1000) - 3600
    const res = await POST(req(evt, SECRET, `t=${t},v1=${signPayload(raw, t, SECRET)}`), params())
    expect(res.status).toBe(400)
  })

  it('404s a store without a connected Stripe account, and an unknown store', async () => {
    vi.mocked(stripeAccountFor).mockResolvedValue(null)
    expect((await POST(req(evt), params())).status).toBe(404)
    vi.mocked(lookupTenantContextBySlug).mockResolvedValue(null)
    expect((await POST(req(evt), params('nope'))).status).toBe(404)
  })

  it('asks Stripe to retry when handling throws', async () => {
    vi.mocked(handleStripeEvent).mockRejectedValue(new Error('db down'))
    const res = await POST(req(evt), params())
    expect(res.status).toBe(503)
  })
})
