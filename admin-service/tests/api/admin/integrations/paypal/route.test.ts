import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (k: string) => k) }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/crypto/token-cipher', () => ({ encryptToken: vi.fn((s: string) => `enc(${s})`) }))
vi.mock('@/lib/tenant-registry', () => ({ deleteIntegrationCredential: vi.fn(), getIntegrationCredential: vi.fn(), saveIntegrationCredential: vi.fn() }))
vi.mock('@/lib/integrations/resolve', async importOriginal => ({ ...(await importOriginal<any>()), storedPaypalCreds: vi.fn() }))
vi.mock('@/lib/integrations/owner', async importOriginal => ({ ...(await importOriginal<any>()), credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<any>()), resolveTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'berlin' })) }))
vi.mock('@/lib/catalog/brand', async importOriginal => ({ ...(await importOriginal<any>()), storeBaseUrlAsync: vi.fn(async () => 'https://berlin.example.com') }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { defaultsForCountry } = await import('@/lib/region/store-region')
  return { getStoreRegion: vi.fn(async () => ({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })) }
})
vi.mock('@/lib/payments/paypal/account', () => ({ paypalOffered: vi.fn() }))
vi.mock('@/lib/payments/paypal/client', async importOriginal => ({
  ...(await importOriginal<any>()),
  testPaypalKeys: vi.fn(),
  listPaypalWebhooks: vi.fn(),
  createPaypalWebhook: vi.fn(),
  deletePaypalWebhook: vi.fn(async () => {}),
}))

import { GET, PUT, POST, DELETE } from '@admin/app/api/(admin)/admin/integrations/paypal/route'
import { authenticateAdmin, requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { deleteIntegrationCredential, getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { storedPaypalCreds } from '@/lib/integrations/resolve'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { paypalOffered } from '@/lib/payments/paypal/account'
import { createPaypalWebhook, deletePaypalWebhook, listPaypalWebhooks, testPaypalKeys } from '@/lib/payments/paypal/client'

const req = (method: string, body?: unknown, qs = '') =>
  new NextRequest(`http://localhost/api/admin/integrations/paypal${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
const clientId = 'AbCdEfGhIjKlMnOpQrSt-sandbox-client'
const secret = 'EFGH-secret-value-0123456789'
const hookUrl = 'https://berlin.example.com/api/webhooks/paypal/berlin'
const saved = () => JSON.parse(String(vi.mocked(saveIntegrationCredential).mock.calls[0][0].configEnc).slice(4, -1))

describe('integrations/paypal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('PAYPAL_PAYMENTS', 'sandbox')
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'owner', scopes: [], email: 'o@x.de' } as any)
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(paypalOffered).mockResolvedValue(true)
    vi.mocked(storedPaypalCreds).mockResolvedValue(null)
    vi.mocked(getIntegrationCredential).mockResolvedValue(null)
    vi.mocked(testPaypalKeys).mockResolvedValue({ ok: true })
    vi.mocked(listPaypalWebhooks).mockResolvedValue([])
    vi.mocked(createPaypalWebhook).mockResolvedValue({ id: 'WH-NEW', url: hookUrl })
  })

  it('answers 404 everywhere while PayPal is not offered', async () => {
    vi.mocked(paypalOffered).mockResolvedValue(false)
    expect((await GET(req('GET'))).status).toBe(404)
    expect((await PUT(req('PUT', { client_id: clientId, secret }))).status).toBe(404)
    expect((await POST(req('POST', undefined, '?action=test'))).status).toBe(404)
    expect((await DELETE(req('DELETE'))).status).toBe(404)
  })

  it('never sends the secret back, and says when the store currency is one PayPal does not take', async () => {
    vi.mocked(storedPaypalCreds).mockResolvedValue({ client_id: clientId, secret, webhook_id: 'WH-1', mode: 'sandbox' })
    const body = await (await GET(req('GET'))).json()
    expect(JSON.stringify(body)).not.toContain(secret)
    expect(JSON.stringify(body)).not.toContain(clientId)
    expect(body).toMatchObject({ connected: true, keysUsable: true, webhookSet: true, webhookUrl: hookUrl, currencySupported: true })
    vi.mocked(getStoreRegion).mockResolvedValueOnce({ country: 'AE', currency: 'AED', isIndia: false } as any)
    expect(await (await GET(req('GET'))).json()).toMatchObject({ currency: 'AED', currencySupported: false })
  })

  it('lets only the owner save or disconnect', async () => {
    vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], scope: string) => scope !== 'credentials:write') as never)
    expect((await PUT(req('PUT', { client_id: clientId, secret }))).status).toBe(403)
    expect((await DELETE(req('DELETE'))).status).toBe(403)
    expect(saveIntegrationCredential).not.toHaveBeenCalled()
  })

  it('refuses keys PayPal does not take on the switch host, live keys in sandbox among them', async () => {
    vi.mocked(testPaypalKeys).mockResolvedValue({ ok: false, status: 401, message: 'Client Authentication failed' })
    const res = await PUT(req('PUT', { client_id: clientId, secret }))
    expect(res.status).toBe(400)
    expect(vi.mocked(testPaypalKeys).mock.calls[0][0]).toMatchObject({ mode: 'sandbox' })
    expect(createPaypalWebhook).not.toHaveBeenCalled()
    expect(saveIntegrationCredential).not.toHaveBeenCalled()
  })

  it('registers the webhook on save and keeps its ID with the keys', async () => {
    expect((await PUT(req('PUT', { client_id: clientId, secret }))).status).toBe(200)
    expect(createPaypalWebhook).toHaveBeenCalledWith(expect.objectContaining({ clientId }), hookUrl, expect.arrayContaining(['CHECKOUT.ORDER.APPROVED', 'PAYMENT.CAPTURE.COMPLETED']))
    expect(saved()).toEqual({ client_id: clientId, secret, webhook_id: 'WH-NEW', mode: 'sandbox' })
  })

  it('saving again makes no second webhook, and a blank secret keeps the saved one', async () => {
    vi.mocked(storedPaypalCreds).mockResolvedValue({ client_id: clientId, secret, webhook_id: 'WH-1', mode: 'sandbox' })
    vi.mocked(listPaypalWebhooks).mockResolvedValue([{ id: 'WH-1', url: hookUrl }])
    expect((await PUT(req('PUT', { client_id: clientId }))).status).toBe(200)
    expect(createPaypalWebhook).not.toHaveBeenCalled()
    expect(saved()).toMatchObject({ secret, webhook_id: 'WH-1' })
  })

  it('disconnecting removes the webhook and the keys', async () => {
    vi.mocked(storedPaypalCreds).mockResolvedValue({ client_id: clientId, secret, webhook_id: 'WH-1', mode: 'sandbox' })
    expect((await DELETE(req('DELETE'))).status).toBe(200)
    expect(deletePaypalWebhook).toHaveBeenCalledWith(expect.objectContaining({ clientId, mode: 'sandbox' }), 'WH-1')
    expect(deleteIntegrationCredential).toHaveBeenCalledWith('t1', 'paypal')
  })
})
