import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/meta-ads/account', () => ({
  ecomMetaAdsAuthorizeUrl: vi.fn(),
  ecomMetaAdsPageUrl: () => 'https://controller.example/marketing/meta-ads',
}))

import { GET } from '@controller/app/api/(controller)/controller/marketing/meta-ads/connect/route'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomMetaAdsAuthorizeUrl } from '@controller/lib/marketing/meta-ads/account'

const get = () => GET(new NextRequest('http://localhost/api/controller/marketing/meta-ads/connect'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
})

describe('marketing/meta-ads/connect', () => {
  it('needs marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    expect(ecomMetaAdsAuthorizeUrl).not.toHaveBeenCalled()
  })

  it('sends the member to Meta', async () => {
    vi.mocked(ecomMetaAdsAuthorizeUrl).mockResolvedValue({ url: 'https://www.facebook.com/v1/dialog/oauth?x=1' })
    expect((await get()).headers.get('location')).toContain('facebook.com')
  })

  it('goes back to the page when Meta is not configured', async () => {
    vi.mocked(ecomMetaAdsAuthorizeUrl).mockResolvedValue({ error: 'not_configured' })
    expect((await get()).headers.get('location')).toBe('https://controller.example/marketing/meta-ads?connected=0&error=not_configured')
  })
})
