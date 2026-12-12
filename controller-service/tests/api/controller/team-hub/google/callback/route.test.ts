import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub/google', () => ({
  CONTROLLER_STATE_OWNER: 'controller',
  controllerRedirectUri: vi.fn(() => 'https://controller.example/cb'),
  controllerTeamHubUrl: vi.fn((tab?: string) => `https://controller.example/team-hub?tab=${tab}`),
}))
vi.mock('@/lib/google/oauth', () => ({ verifyTeamState: vi.fn(), exchangeCode: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ saveGoogleAccount: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/team-hub/google/callback/route'
import { requireController } from '@/lib/controller-auth/gate'
import { exchangeCode, verifyTeamState } from '@/lib/google/oauth'
import { saveGoogleAccount } from '@controller/lib/team-hub'

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/controller/team-hub/google/callback?${qs}`))
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/controller/team-hub/google/callback', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

describe('controller team-hub/google/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1' } as any)
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 'controller' } as any)
  })

  it('GET hands the code to the page in the URL fragment, never the query', async () => {
    const html = await (await get('code=abc&state=st')).text()
    expect(html).toContain('/team-hub?tab=meetings#google_code=abc&amp;google_state=st')
    expect(verifyTeamState).toHaveBeenCalledWith('st', 'ctl_team_hub_google')
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it('GET reports a bad or foreign state, a denial and a missing code', async () => {
    vi.mocked(verifyTeamState).mockReturnValue(null)
    expect(await (await get('code=abc&state=bad')).text()).toContain('google_error=bad_state')
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 't1' } as any)
    expect(await (await get('code=abc&state=st')).text()).toContain('google_error=bad_state')
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 'controller' } as any)
    expect(await (await get('error=access_denied&state=st')).text()).toContain('google_error=access_denied')
    expect(await (await get('state=st')).text()).toContain('google_error=missing_params')
  })

  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ code: 'c', state: 's' })).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it('POST exchanges the code and saves the account for the member who started it', async () => {
    vi.mocked(exchangeCode).mockResolvedValue({ email: 'me@x.co' } as any)
    const res = await post({ code: 'c', state: 's' })
    expect(await res.json()).toEqual({ ok: true, email: 'me@x.co' })
    expect(exchangeCode).toHaveBeenCalledWith('c', 'https://controller.example/cb')
    expect(saveGoogleAccount).toHaveBeenCalledWith('a1', { email: 'me@x.co' })
  })

  it('POST refuses another member\'s state, a store\'s state and a bad state', async () => {
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a2', tenantId: 'controller' } as any)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 't1' } as any)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    vi.mocked(verifyTeamState).mockReturnValue(null)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it('POST 400s on a missing code', async () => {
    expect((await post({ state: 's' })).status).toBe(400)
  })
})
