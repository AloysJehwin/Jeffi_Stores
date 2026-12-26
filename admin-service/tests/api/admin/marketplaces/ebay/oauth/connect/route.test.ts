import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ withPlan: vi.fn(async (admin: unknown) => admin) }))
vi.mock('@/lib/shared/oauth-state', () => ({ signAdminState: vi.fn(() => 'signed-state') }))
vi.mock('@/lib/integrations/oauth', () => ({ adminReturnBase: vi.fn(async () => 'https://admin.shop.in') }))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: vi.fn(async () => null) }))

import { GET } from '@admin/app/api/(admin)/admin/marketplaces/ebay/oauth/connect/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { signAdminState } from '@/lib/shared/oauth-state'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'

const req = () => new NextRequest('http://localhost/api/admin/marketplaces/ebay/oauth/connect')
const loc = (r: Response) => r.headers.get('location') ?? ''
const keys = { client_id: 'Store-App-SBX-1', client_secret: 'SBX-secret', ru_name: 'Store-App-ru' }

describe('GET marketplaces/ebay/oauth/connect', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('relays a scope rejection (ebay:write)', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(vi.mocked(requireAdminScope).mock.calls[0][1]).toBe('ebay:write')
  })

  it('sends the owner back to the settings when the app keys are not saved', async () => {
    expect(loc(await GET(req()))).toBe('https://admin.shop.in/channels/ebay?connected=0&provider=ebay&error=keys_required')
    vi.mocked(resolveMarketplaceCreds).mockResolvedValue({ mode: 'live', fields: { client_id: 'x' } } as any)
    expect(loc(await GET(req()))).toContain('error=keys_required')
  })

  it("opens eBay's consent with the store's own app and a signed state for this store", async () => {
    vi.mocked(resolveMarketplaceCreds).mockResolvedValue({ mode: 'sandbox', fields: keys } as any)
    const url = new URL(loc(await GET(req())))
    expect(url.host).toBe('auth.sandbox.ebay.com')
    expect(url.searchParams.get('client_id')).toBe(keys.client_id)
    expect(url.searchParams.get('redirect_uri')).toBe(keys.ru_name)
    expect(url.searchParams.get('state')).toBe('signed-state')
    expect(vi.mocked(signAdminState).mock.calls[0][0]).toMatchObject({ tenantId: 't1', provider: 'ebay_seller', returnBase: 'https://admin.shop.in' })
    expect(url.toString()).not.toContain(keys.client_secret)
  })
})
