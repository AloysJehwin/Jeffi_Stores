import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/integrations/oauth', () => ({ adminReturnBase: vi.fn(async () => 'https://admin.example') }))
vi.mock('@/lib/integrations/owner', () => ({ credentialOwnerId: vi.fn(async () => 't1') }))
vi.mock('@/lib/google/oauth', () => ({
  googleConfigured: vi.fn(),
  signTeamState: vi.fn(() => 'signed'),
  authorizeUrl: vi.fn(() => 'https://accounts.google.com/o/oauth2/v2/auth?x=1'),
  teamRedirectUri: vi.fn(() => 'https://platform/api/admin/team-hub/google/callback'),
}))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/google/connect/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { authorizeUrl, googleConfigured, signTeamState } from '@/lib/google/oauth'

const req = () => new NextRequest('http://localhost/api/admin/team-hub/google/connect')

describe('GET /api/admin/team-hub/google/connect', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as any)
    vi.mocked(googleConfigured).mockReturnValue(true)
  })

  it('is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await GET(req())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
  })

  it('redirects to Google with a state naming the admin, tenant and return host', async () => {
    const res = await GET(req())
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toContain('accounts.google.com')
    expect(signTeamState).toHaveBeenCalledWith('a1', 't1', 'https://admin.example')
    expect(authorizeUrl).toHaveBeenCalledWith({ redirectUri: 'https://platform/api/admin/team-hub/google/callback', state: 'signed' })
  })

  it('503s when no Google client is configured', async () => {
    vi.mocked(googleConfigured).mockReturnValue(false)
    expect((await GET(req())).status).toBe(503)
  })
})
