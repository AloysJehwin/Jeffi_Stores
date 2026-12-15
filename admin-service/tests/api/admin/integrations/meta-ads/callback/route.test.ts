import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/shared/oauth-state', () => ({ verifyAdminState: vi.fn(), returnToAdmin: vi.fn((u: string) => NextResponse.redirect(u)) }))
vi.mock('@/lib/integrations/oauth', () => ({
  oauthRedirectUri: vi.fn(() => 'https://app/cb'),
  errorParam: vi.fn((e: unknown) => String(e instanceof Error ? e.message : e).replace(/\s+/g, '_')),
}))
vi.mock('@/lib/catalog/meta', () => ({
  exchangeCodeForToken: vi.fn(async () => 'short'),
  getLongLivedToken: vi.fn(async () => ({ token: 'long', expiresInSec: 3600 })),
  getMetaConfig: vi.fn(async () => ({ source: 'platform' })),
  getMetaUser: vi.fn(async () => ({ id: 'fb1', granted: ['ads_management', 'ads_read'] })),
}))
vi.mock('@/lib/meta-ads/client', () => ({ readMetaAdsConfig: vi.fn(async () => ({ pixel_id: 'px' })), saveMetaAdsConfig: vi.fn() }))
vi.mock('@/lib/meta-ads/owner', () => ({ metaAdsCallbackPage: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/integrations/meta-ads/callback/route'
import { verifyAdminState } from '@/lib/shared/oauth-state'
import { saveMetaAdsConfig } from '@/lib/meta-ads/client'
import { metaAdsCallbackPage } from '@/lib/meta-ads/owner'
import { getMetaConfig } from '@/lib/catalog/meta'

const req = (qs: string) => new NextRequest(`http://localhost/api/admin/integrations/meta-ads/callback${qs}`)
const loc = (r: Response) => r.headers.get('location')
const ECOM = 'https://controller.jeffistores.in/marketing/meta-ads'

describe('GET integrations/meta-ads/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'meta_ads', metaApp: 'own' } as any)
    vi.mocked(metaAdsCallbackPage).mockResolvedValue('https://admin.shop.in/meta-ads')
  })

  it('fails on a provider error, a bad state or a missing code', async () => {
    expect(loc(await GET(req('?error=access_denied&state=s')))).toBe('https://admin.shop.in/meta-ads?connected=0&provider=meta_ads&error=access_denied')
    expect(loc(await GET(req('?code=c')))).toContain('error=bad_state')
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'google' } as any)
    expect(loc(await GET(req('?code=c&state=s')))).toContain('error=bad_state')
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 't1', provider: 'meta_ads' } as any)
    expect(loc(await GET(req('?state=s')))).toContain('error=missing_params')
    expect(saveMetaAdsConfig).not.toHaveBeenCalled()
  })

  it('stores the long-lived token with the granted permissions and keeps the pixel', async () => {
    expect(loc(await GET(req('?code=abc&state=s')))).toBe('https://admin.shop.in/meta-ads?connected=1&pick=1')
    expect(getMetaConfig).toHaveBeenCalledWith('t1', 'own')
    expect(saveMetaAdsConfig).toHaveBeenCalledWith('t1', expect.objectContaining({ access_token: 'long', pixel_id: 'px', fb_user_id: 'fb1', granted: ['ads_management', 'ads_read'], connected_via: 'oauth' }))
  })

  it('saves ecom under its owner id with the platform app and returns to the controller page', async () => {
    vi.mocked(verifyAdminState).mockReturnValue({ tenantId: 'ecom-owner', provider: 'meta_ads', metaApp: 'platform' } as any)
    vi.mocked(metaAdsCallbackPage).mockResolvedValue(ECOM)
    expect(loc(await GET(req('?code=abc&state=s')))).toBe(`${ECOM}?connected=1&pick=1`)
    expect(getMetaConfig).toHaveBeenCalledWith('ecom-owner', 'platform')
    expect(saveMetaAdsConfig).toHaveBeenCalledWith('ecom-owner', expect.objectContaining({ access_token: 'long' }))
  })
})
