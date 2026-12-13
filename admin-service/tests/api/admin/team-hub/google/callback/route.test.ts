import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/integrations/oauth', () => ({ tenantAdminBase: vi.fn(async () => 'https://admin.example') }))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/google/oauth', () => ({
  verifyTeamState: vi.fn(),
  exchangeCode: vi.fn(),
  teamRedirectUri: vi.fn(() => 'https://platform/cb'),
}))
vi.mock('@/lib/team-hub/google-account', () => ({ saveGoogleAccount: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/team-hub/google/callback/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { exchangeCode, verifyTeamState } from '@/lib/google/oauth'
import { saveGoogleAccount } from '@/lib/team-hub/google-account'

const get = (qs: string) => GET(new NextRequest(`http://localhost/api/admin/team-hub/google/callback?${qs}`))
const post = (body: unknown) => POST(new NextRequest('http://localhost/api/admin/team-hub/google/callback', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

describe('team-hub/google/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 't1' } as any)
  })

  it('GET hands the code to the admin page in the URL fragment, never the query', async () => {
    const html = await (await get('code=abc&state=st')).text()
    expect(html).toContain('/team-hub?tab=meetings#google_code=abc&amp;google_state=st')
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it('GET reports a bad state, a denial and a missing code', async () => {
    vi.mocked(verifyTeamState).mockReturnValue(null)
    expect(await (await get('code=abc&state=bad')).text()).toContain('google_error=bad_state')
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 't1' } as any)
    expect(await (await get('error=access_denied&state=st')).text()).toContain('google_error=access_denied')
    expect(await (await get('state=st')).text()).toContain('google_error=missing_params')
  })

  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ code: 'c', state: 's' })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it('POST exchanges the code and saves the account for the admin who started it', async () => {
    vi.mocked(exchangeCode).mockResolvedValue({ email: 'me@x.co' } as any)
    const res = await post({ code: 'c', state: 's' })
    expect(await res.json()).toEqual({ ok: true, email: 'me@x.co' })
    expect(exchangeCode).toHaveBeenCalledWith('c', 'https://platform/cb')
    expect(saveGoogleAccount).toHaveBeenCalledWith('a1', { email: 'me@x.co' })
  })

  it('POST refuses another admin\'s state, another store\'s state and a bad state', async () => {
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a2', tenantId: 't1' } as any)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    vi.mocked(verifyTeamState).mockReturnValue({ adminId: 'a1', tenantId: 'other' } as any)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    vi.mocked(verifyTeamState).mockReturnValue(null)
    expect((await post({ code: 'c', state: 's' })).status).toBe(400)
    expect(exchangeCode).not.toHaveBeenCalled()
  })

  it('POST 400s on a missing code', async () => {
    expect((await post({ state: 's' })).status).toBe(400)
  })
})
