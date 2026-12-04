import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/channels/route', () => ({ withPlan: vi.fn(async (admin: unknown) => admin) }))
vi.mock('@/lib/shared/oauth-state', () => ({ signAdminState: vi.fn(() => 'signed-state') }))
vi.mock('@/lib/integrations/oauth', () => ({ oauthRedirectUri: vi.fn(() => 'https://app/cb'), adminReturnBase: vi.fn(async () => 'https://admin.shop.in') }))
vi.mock('@/lib/integrations/own-apps', () => ({ resolveOAuthApp: vi.fn() }))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: vi.fn(async () => null), saveMarketplaceCreds: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/flipkart/oauth/connect/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { signAdminState } from '@/lib/shared/oauth-state'
import { resolveOAuthApp } from '@/lib/integrations/own-apps'

const req = (qs = '') => new NextRequest(`http://localhost/api/admin/flipkart/oauth/connect${qs}`)
const loc = (r: Response) => r.headers.get('location')

describe('GET flipkart/oauth/connect', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('CRON_SECRET', 'secret')
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    vi.mocked(resolveOAuthApp).mockResolvedValue({ source: 'platform', app: { clientId: 'cid' } } as any)
  })
  afterEach(() => vi.unstubAllEnvs())

  it('relays a scope rejection (flipkart:write)', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req('?location=LOC1'))).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'flipkart:write')
  })

  it('bounces back without a location or a configured app', async () => {
    expect(loc(await GET(req()))).toBe('https://admin.shop.in/flipkart?connected=0&provider=flipkart&error=location_required')
    vi.mocked(resolveOAuthApp).mockResolvedValue(null as any)
    expect(loc(await GET(req('?location=LOC1')))).toContain('error=not_configured')
    expect(signAdminState).not.toHaveBeenCalled()
  })

  it('redirects to Flipkart consent with the location and mode in the signed state', async () => {
    const u = new URL(loc(await GET(req('?location=LOC1&mode=sandbox')))!)
    expect(u.origin + u.pathname).toBe('https://sandbox-api.flipkart.net/oauth-service/oauth/authorize')
    expect(Object.fromEntries(u.searchParams)).toEqual({ client_id: 'cid', redirect_uri: 'https://app/cb', response_type: 'code', scope: 'Seller_Api', state: 'signed-state' })
    expect(signAdminState).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', provider: 'flipkart_seller', app: 'platform', locationId: 'LOC1', mode: 'sandbox' }))
  })
})
