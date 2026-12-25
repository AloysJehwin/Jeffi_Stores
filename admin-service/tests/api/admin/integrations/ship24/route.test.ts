import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const { mockAdmin, mockHasScope, mockRegion, mockTenant, mockTest, mockAccount, mockSummary, mockSave, mockDelete } = vi.hoisted(() => ({
  mockAdmin: vi.fn(), mockHasScope: vi.fn(), mockRegion: vi.fn(), mockTenant: vi.fn(), mockTest: vi.fn(),
  mockAccount: vi.fn(), mockSummary: vi.fn(), mockSave: vi.fn(), mockDelete: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: mockAdmin }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: mockHasScope }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://berlin.jeffi.test' }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: mockTenant }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: mockRegion }))
vi.mock('@/lib/shipping/aggregators/ship24', () => ({ testShip24Key: mockTest }))
vi.mock('@/lib/shipping/aggregators/ship24-account', () => ({
  ship24Account: mockAccount, ship24Summary: mockSummary, saveShip24Account: mockSave, deleteShip24Account: mockDelete,
}))

import { DELETE, GET, POST } from '@admin/app/api/(admin)/admin/integrations/ship24/route'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const URL_ = 'http://localhost/api/admin/integrations/ship24'
const post = (body: unknown) => new NextRequest(URL_, { method: 'POST', body: JSON.stringify(body) })

describe('integrations/ship24', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // The platform's address for shared webhooks is not the store's.
    vi.stubEnv('PUBLIC_WEBHOOK_BASE_URL', 'https://hooks.test/')
    mockAdmin.mockResolvedValue({ adminId: 'a1', role: 'super_admin', scopes: [], email: 'o@x.de' })
    mockHasScope.mockReturnValue(true)
    mockRegion.mockResolvedValue(GERMANY)
    mockTenant.mockResolvedValue({ tenantId: 't1', slug: 'berlin' })
    mockSummary.mockResolvedValue({ connected: true, webhookSecretSet: true, updatedAt: null })
    mockAccount.mockResolvedValue({ apiKey: 'saved-key', webhookSecret: 's' })
  })

  it('shows the state and the webhook address, never the key', async () => {
    const res = await GET(new NextRequest(URL_))
    const body = await res.json()
    expect(body).toEqual({ connected: true, webhookSecretSet: true, updatedAt: null, webhookUrl: 'https://berlin.jeffi.test/api/webhooks/ship24/berlin', editable: true })
    expect(JSON.stringify(body)).not.toContain('saved-key')
  })

  it('is not offered to an Indian store', async () => {
    mockRegion.mockResolvedValue({ ...GERMANY, country: 'IN', isIndia: true })
    expect((await GET(new NextRequest(URL_))).status).toBe(404)
  })

  it('lets only the owner save, and saves a key only once Ship24 accepts it', async () => {
    mockHasScope.mockImplementation((_r: string, _s: string[], scope: string) => scope !== 'credentials:write')
    expect((await POST(post({ action: 'save', api_key: 'apikey-123' }))).status).toBe(403)
    expect(mockHasScope).toHaveBeenCalledWith('super_admin', [], 'credentials:write')
    mockHasScope.mockReturnValue(true)
    mockTest.mockResolvedValueOnce({ ok: false, reason: 'unauthorized', code: 'auth_invalid_api_key' })
    expect((await POST(post({ action: 'save', api_key: 'apikey-123' }))).status).toBe(400)
    expect(mockSave).not.toHaveBeenCalled()
    mockTest.mockResolvedValueOnce({ ok: true, value: null })
    expect((await POST(post({ action: 'save', api_key: 'apikey-123', webhook_secret: 'sec' }))).status).toBe(200)
    expect(mockSave).toHaveBeenCalledWith('t1', { apiKey: 'apikey-123', webhookSecret: 'sec' }, 'o@x.de')
  })

  it('tests the saved key and says why it fails', async () => {
    mockTest.mockResolvedValueOnce({ ok: false, reason: 'quota', code: 'quota_limit_reached' })
    expect(await (await POST(post({ action: 'test' }))).json()).toEqual({ ok: false, reason: 'quota' })
    expect(mockTest).toHaveBeenCalledWith('saved-key')
  })

  it('disconnects', async () => {
    expect((await DELETE(new NextRequest(URL_, { method: 'DELETE' }))).status).toBe(200)
    expect(mockDelete).toHaveBeenCalledWith('t1')
  })
})
