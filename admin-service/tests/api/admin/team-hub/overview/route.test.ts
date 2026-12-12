import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/overview', () => ({ getTeamHubOverview: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/overview/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getTeamHubOverview } from '@/lib/team-hub/overview'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/overview', () => {
  it('GET is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('overview'))
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(getTeamHubOverview).not.toHaveBeenCalled()
  })

  it('returns the overview for the caller', async () => {
    vi.mocked(getTeamHubOverview).mockResolvedValue({ online: 2 } as any)
    expect(await (await GET(req('overview'))).json()).toEqual({ online: 2 })
    expect(getTeamHubOverview).toHaveBeenCalledWith('a1')
  })
})
