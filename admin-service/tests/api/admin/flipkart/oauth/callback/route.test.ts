import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ exchange: vi.fn(), test: vi.fn(), save: vi.fn() }))
vi.mock('@/lib/shared/oauth-state', () => ({ verifyAdminState: vi.fn(), returnToAdmin: vi.fn((u: string) => NextResponse.redirect(u)) }))
vi.mock('@/lib/integrations/oauth', () => ({
  oauthRedirectUri: vi.fn(() => 'https://app/cb'),
  tenantAdminBase: vi.fn(async () => 'https://admin.shop.in'),
  errorParam: vi.fn((e: unknown) => String(e instanceof Error ? e.message : e).replace(/\s+/g, '_')),
}))
vi.mock('@/lib/integrations/own-apps', () => ({ appForSource: vi.fn(), appFieldsForTokens: vi.fn(() => ({ client_id: 'cid' })) }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: vi.fn(async () => null), saveMarketplaceCreds: m.save }))
vi.mock('@/lib/marketplace/flipkart-auth', () => ({ exchangeFlipkartCode: m.exchange }))
vi.mock('@/lib/marketplace/registry', () => ({ getAdapter: () => ({ test: m.test }) }))

import { GET } from '@admin/app/api/(admin)/admin/flipkart/oauth/callback/route'
import { verifyAdminState } from '@/lib/shared/oauth-state'
import { appForSource } from '@/lib/integrations/own-apps'

const req = (qs: string) => new NextRequest(`http://localhost/api/admin/flipkart/oauth/callback${qs}`)
const back = 'https://admin.shop.in/flipkart'
const loc = (r: Response) => r.headers.get('location')

describe('GET flipkart/oauth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'flipkart_seller', app: 'platform', locationId: 'LOC1', mode: 'live' } as any)
    vi.mocked(appForSource).mockResolvedValue({ clientId: 'cid', clientSecret: 'sec' } as any)
    m.exchange.mockResolvedValue('rt')
    m.test.mockResolvedValue({ ok: true, message: 'ok' })
  })

  it('fails on a provider error, a wrong-provider state, a missing code or an unconfigured app', async () => {
    expect(loc(await GET(req('?error=access_denied&state=s')))).toBe(`${back}?connected=0&provider=flipkart&error=access_denied`)
    expect(loc(await GET(req('?state=s')))).toContain('error=missing_params')
    vi.mocked(appForSource).mockResolvedValue(null as any)
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=not_configured')
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'google' } as any)
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=bad_state')
    expect(m.save).not.toHaveBeenCalled()
  })

  it('saves the refresh token on the state tenant once a Seller API call works', async () => {
    expect(loc(await GET(req('?code=abc&state=s')))).toBe(`${back}?connected=1`)
    expect(m.exchange.mock.calls[0][2]).toEqual({ code: 'abc', state: 's', redirectUri: 'https://app/cb' })
    expect(m.save).toHaveBeenCalledWith('flipkart', expect.objectContaining({ mode: 'live', fields: { refresh_token: 'rt', location_id: 'LOC1', client_id: 'cid' } }), 't1')
  })

  it('stores nothing when the check or the exchange fails', async () => {
    m.test.mockResolvedValueOnce({ ok: false, message: 'no access' })
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=no_access')
    m.exchange.mockRejectedValueOnce(new Error('bad code'))
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=bad_code')
    expect(m.save).not.toHaveBeenCalled()
  })
})
