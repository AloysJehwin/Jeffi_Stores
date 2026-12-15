import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/marketing/google-ads/account', () => ({
  ecomAdsPageUrl: () => 'https://controller.example/marketing/google-ads',
  verifyEcomAdsState: vi.fn(),
  finishEcomAdsOAuth: vi.fn(),
}))

import { GET, POST } from '@controller/app/api/(controller)/controller/marketing/google-ads/callback/route'
import { requireController } from '@/lib/controller-auth/gate'
import { finishEcomAdsOAuth, verifyEcomAdsState } from '@controller/lib/marketing/google-ads/account'

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/controller/marketing/google-ads/callback?${qs}`))
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/marketing/google-ads/callback', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
  vi.mocked(verifyEcomAdsState).mockReturnValue(true as any)
})

describe('marketing/google-ads/callback', () => {
  it('GET hands the code to the page in the fragment, never the query', async () => {
    const html = await (await get('code=abc&state=st')).text()
    expect(html).toContain('/marketing/google-ads#ads_code=abc')
    expect(html).toContain('ads_state=st')
    expect(finishEcomAdsOAuth).not.toHaveBeenCalled()
  })

  it('GET reports a bad state, a denial and a missing code', async () => {
    vi.mocked(verifyEcomAdsState).mockReturnValue(false as any)
    expect(await (await get('code=abc&state=bad')).text()).toContain('ads_error=bad_state')
    vi.mocked(verifyEcomAdsState).mockReturnValue(true as any)
    expect(await (await get('error=access_denied&state=st')).text()).toContain('ads_error=access_denied')
    expect(await (await get('state=st')).text()).toContain('ads_error=missing_params')
  })

  it('POST finishes only for the member who started it, under marketing:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ code: 'c', state: 's' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'marketing:write')
    vi.mocked(requireController).mockResolvedValue({ userId: 'u1', email: 'a@x.in' } as any)
    vi.mocked(verifyEcomAdsState).mockReturnValue(false as any)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    expect(verifyEcomAdsState).toHaveBeenCalledWith('s', 'u1')
    expect(finishEcomAdsOAuth).not.toHaveBeenCalled()
  })

  it('POST saves the sign-in, and says when Google is not configured', async () => {
    vi.mocked(finishEcomAdsOAuth).mockResolvedValue({ ok: true } as any)
    expect((await (await post({ code: 'c', state: 's' })).json()).ok).toBe(true)
    expect(finishEcomAdsOAuth).toHaveBeenCalledWith('c')
    vi.mocked(finishEcomAdsOAuth).mockResolvedValue({ ok: false, error: 'not_configured' } as any)
    expect((await post({ code: 'c', state: 's' })).status).toBe(503)
    expect((await post({ code: '', state: 's' })).status).toBe(400)
  })
})
