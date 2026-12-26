import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ finish: vi.fn(), test: vi.fn(), save: vi.fn(), wait: vi.fn(), owner: vi.fn() }))
vi.mock('@/lib/shared/oauth-state', () => ({ verifyAdminState: vi.fn(), returnToAdmin: vi.fn((u: string) => NextResponse.redirect(u)) }))
vi.mock('@/lib/integrations/oauth', () => ({
  tenantAdminBase: vi.fn(async () => 'https://admin.shop.in'),
  errorParam: vi.fn((e: unknown) => String(e instanceof Error ? e.message : e).replace(/\s+/g, '_')),
}))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: m.owner }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: vi.fn(async () => ({ mode: 'live', fields: { client_id: 'cid' } })), saveMarketplaceCreds: m.save }))
vi.mock('@/lib/marketplace/ebay/connect', () => ({ finishConnect: m.finish }))
vi.mock('@/lib/marketplace/ebay/kit', () => ({ ebayKitAdapter: () => ({ test: m.test }), ebayKit: { fields: [{ key: 'client_id', label: 'App ID' }], adapter: () => ({}) } }))
vi.mock('@/lib/marketplace/ebay/store', () => ({ waitForChoice: m.wait }))

import { GET } from '@admin/app/api/(admin)/admin/marketplaces/ebay/oauth/callback/route'
import { verifyAdminState } from '@/lib/shared/oauth-state'

const req = (qs: string) => new NextRequest(`http://localhost/api/admin/marketplaces/ebay/oauth/callback${qs}`)
const back = 'https://admin.shop.in/channels/ebay'
const loc = (r: Response) => r.headers.get('location')
const connected = { mode: 'live', fields: { client_id: 'cid', refresh_token: 'rt', refresh_token_expires_at: '2028-06-01T00:00:00.000Z' } }

describe('GET marketplaces/ebay/oauth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'ebay_seller' } as any)
    m.owner.mockResolvedValue('t1')
    m.finish.mockResolvedValue(connected)
    m.test.mockResolvedValue({ ok: true, message: 'ok' })
  })

  it('fails on a refused consent, a wrong state, another store or a missing code', async () => {
    expect(loc(await GET(req('?isAuthSuccessful=false&state=s')))).toBe(`${back}?connected=0&provider=ebay&error=declined`)
    expect(loc(await GET(req('?state=s')))).toContain('error=missing_params')
    m.owner.mockResolvedValueOnce('t2')
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=bad_state')
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'flipkart_seller' } as any)
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=bad_state')
    expect(m.save).not.toHaveBeenCalled()
  })

  it('keeps the refresh token once a call with it works, and new products wait for a choice', async () => {
    expect(loc(await GET(req('?code=v%5E1.1%23abc&state=s')))).toBe(`${back}?connected=1`)
    expect(m.finish.mock.calls[0][1]).toBe('v^1.1#abc')
    expect(m.save).toHaveBeenCalledWith('ebay', connected, 't1')
    expect(m.wait).toHaveBeenCalledOnce()
  })

  it('keeps nothing when the check or the exchange fails', async () => {
    m.test.mockResolvedValueOnce({ ok: false, message: 'no access' })
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=no_access')
    m.finish.mockRejectedValueOnce(new Error('code ended'))
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=code_ended')
    expect(m.save).not.toHaveBeenCalled()
    expect(m.wait).not.toHaveBeenCalled()
  })
})
