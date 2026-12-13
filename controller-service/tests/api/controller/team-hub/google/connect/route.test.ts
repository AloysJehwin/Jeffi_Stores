import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub/google', () => ({ CONTROLLER_STATE_OWNER: 'controller', controllerRedirectUri: vi.fn(() => 'https://controller.example/api/controller/team-hub/google/callback') }))
vi.mock('@/lib/google/oauth', () => ({
  googleConfigured: vi.fn(),
  signTeamState: vi.fn(() => 'signed'),
  authorizeUrl: vi.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth?x=1'),
}))

import { GET } from '@controller/app/api/(controller)/controller/team-hub/google/connect/route'
import { requireController } from '@/lib/controller-auth/gate'
import { authorizeUrl, googleConfigured, signTeamState } from '@/lib/google/oauth'

const req = () => new NextRequest('http://localhost/api/controller/team-hub/google/connect')

describe('GET /api/controller/team-hub/google/connect', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1', email: 'me@x.co' } as any)
    vi.mocked(googleConfigured).mockReturnValue(true)
  })

  it('is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
  })

  it('redirects to Google with a state naming the member and the controller', async () => {
    const res = await GET(req())
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toContain('accounts.google.com')
    expect(signTeamState).toHaveBeenCalledWith('a1', 'controller', undefined, 'ctl_team_hub_google')
    expect(authorizeUrl).toHaveBeenCalledWith({ redirectUri: 'https://controller.example/api/controller/team-hub/google/callback', state: 'signed', loginHint: 'me@x.co' })
  })

  it('503s when no Google client is configured', async () => {
    vi.mocked(googleConfigured).mockReturnValue(false)
    expect((await GET(req())).status).toBe(503)
  })
})
