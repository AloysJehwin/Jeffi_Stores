import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (k: string) => k) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/crypto/token-cipher', () => ({ encryptToken: vi.fn((s: string) => `enc(${s})`) }))
vi.mock('@/lib/tenant-registry', () => ({ deleteIntegrationCredential: vi.fn(), getIntegrationCredential: vi.fn(), saveIntegrationCredential: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ storedStripeCreds: vi.fn() }))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'berlin' })) }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: vi.fn(async () => 'https://berlin.example.com') }))
vi.mock('@/lib/payments/stripe/account', () => ({ stripeOffered: vi.fn() }))
vi.mock('@/lib/payments/stripe/client', () => ({ testStripeKey: vi.fn() }))

import { GET, PUT, POST, DELETE } from '@admin/app/api/(admin)/admin/integrations/stripe/route'
import { authenticateAdmin, requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { deleteIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { storedStripeCreds } from '@/lib/integrations/resolve'
import { getIntegrationCredential } from '@/lib/tenant-registry'
import { stripeOffered } from '@/lib/payments/stripe/account'
import { testStripeKey } from '@/lib/payments/stripe/client'

const req = (method: string, body?: unknown, qs = '') =>
  new NextRequest(`http://localhost/api/admin/integrations/stripe${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const rkTest = 'rk_test_' + 'a'.repeat(30)
const secret = 'whsec_' + 'b'.repeat(30)

describe('integrations/stripe', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('STRIPE_PAYMENTS', 'test')
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'owner', scopes: [], email: 'o@x.de' } as any)
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(stripeOffered).mockResolvedValue(true)
    vi.mocked(storedStripeCreds).mockResolvedValue(null)
    vi.mocked(getIntegrationCredential).mockResolvedValue(null)
    vi.mocked(testStripeKey).mockResolvedValue({ ok: true, livemode: false })
  })

  it('answers 404 everywhere while Stripe is not offered', async () => {
    vi.mocked(stripeOffered).mockResolvedValue(false)
    expect((await GET(req('GET'))).status).toBe(404)
    expect((await PUT(req('PUT', { restricted_key: rkTest, webhook_secret: secret }))).status).toBe(404)
    expect((await POST(req('POST', undefined, '?action=test'))).status).toBe(404)
    expect((await DELETE(req('DELETE'))).status).toBe(404)
  })

  it('never sends the key or the secret back', async () => {
    vi.mocked(storedStripeCreds).mockResolvedValue({ restricted_key: rkTest, webhook_secret: secret })
    const body = await (await GET(req('GET'))).json()
    expect(JSON.stringify(body)).not.toContain(rkTest)
    expect(JSON.stringify(body)).not.toContain(secret)
    expect(body).toMatchObject({ connected: true, webhookSecretSet: true, webhookUrl: 'https://berlin.example.com/api/webhooks/stripe/berlin' })
  })

  it('lets only the owner save or disconnect', async () => {
    vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], scope: string) => scope !== 'credentials:write') as never)
    expect((await PUT(req('PUT', { restricted_key: rkTest, webhook_secret: secret }))).status).toBe(403)
    expect((await DELETE(req('DELETE'))).status).toBe(403)
    expect(saveIntegrationCredential).not.toHaveBeenCalled()
    expect(deleteIntegrationCredential).not.toHaveBeenCalled()
  })

  it('refuses a secret key and a live key in test mode', async () => {
    const r1 = await PUT(req('PUT', { restricted_key: 'sk_test_' + 'a'.repeat(30), webhook_secret: secret }))
    expect(r1.status).toBe(400)
    expect((await r1.json()).code).toBe('secret_key')
    const r2 = await PUT(req('PUT', { restricted_key: 'rk_live_' + 'a'.repeat(30), webhook_secret: secret }))
    expect((await r2.json()).code).toBe('wrong_mode')
    expect(testStripeKey).not.toHaveBeenCalled()
  })

  it('saves a restricted test key Stripe accepts, encrypted', async () => {
    const res = await PUT(req('PUT', { restricted_key: rkTest, webhook_secret: secret }))
    expect(res.status).toBe(200)
    const saved = vi.mocked(saveIntegrationCredential).mock.calls[0][0] as any
    expect(saved).toMatchObject({ tenantId: 't1', provider: 'stripe' })
    expect(saved.configEnc).toContain('enc(')
    expect(JSON.stringify(saved.meta)).not.toContain(rkTest)
  })

  it('refuses a key Stripe turns down, or one for live money', async () => {
    vi.mocked(testStripeKey).mockResolvedValueOnce({ ok: false, message: 'no', status: 401 })
    expect((await PUT(req('PUT', { restricted_key: rkTest, webhook_secret: secret }))).status).toBe(400)
    vi.mocked(testStripeKey).mockResolvedValueOnce({ ok: true, livemode: true })
    expect((await PUT(req('PUT', { restricted_key: rkTest, webhook_secret: secret }))).status).toBe(400)
    expect(saveIntegrationCredential).not.toHaveBeenCalled()
  })

  it('tests the saved key and disconnects', async () => {
    vi.mocked(storedStripeCreds).mockResolvedValue({ restricted_key: rkTest, webhook_secret: secret })
    expect(await (await POST(req('POST', undefined, '?action=test'))).json()).toMatchObject({ ok: true })
    expect((await DELETE(req('DELETE'))).status).toBe(200)
    expect(deleteIntegrationCredential).toHaveBeenCalledWith('t1', 'stripe')
  })

  it('GET relays a scope rejection', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req('GET'))).status).toBe(403)
  })
})
