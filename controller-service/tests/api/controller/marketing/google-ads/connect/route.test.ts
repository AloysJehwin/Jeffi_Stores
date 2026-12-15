import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/account', () => ({
  ecomAdsAuthorizeUrl: vi.fn(),
  ecomAdsPageUrl: () => 'https://controller.example/marketing/google-ads',
}))

import { GET } from '@controller/app/api/(controller)/controller/marketing/google-ads/connect/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomAdsAuthorizeUrl } from '@controller/lib/marketing/google-ads/account'

const get = () => GET(new NextRequest('http://localhost/api/controller/marketing/google-ads/connect'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/google-ads/connect', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(ecomAdsAuthorizeUrl).not.toHaveBeenCalled()
  })

  it('sends the member to Google with their own signed state', async () => {
    vi.mocked(ecomAdsAuthorizeUrl).mockReturnValue('https://accounts.google.com/o/oauth2/v2/auth?x=1')
    const res = await get()
    expect(res.headers.get('location')).toContain('accounts.google.com')
    expect(ecomAdsAuthorizeUrl).toHaveBeenCalledWith('u1', 'a@x.in')
  })

  it('goes back to the page when Google is not configured', async () => {
    vi.mocked(ecomAdsAuthorizeUrl).mockReturnValue(null)
    expect((await get()).headers.get('location')).toBe('https://controller.example/marketing/google-ads#ads_error=not_configured')
  })
})
