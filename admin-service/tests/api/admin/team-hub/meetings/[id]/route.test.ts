import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/meetings', () => ({ updateMeeting: vi.fn(), cancelMeeting: vi.fn() }))

import { PATCH, DELETE } from '@admin/app/api/(admin)/admin/team-hub/meetings/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { updateMeeting, cancelMeeting } from '@/lib/team-hub/meetings'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/meetings/[id]', () => {
  it('PATCH is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await PATCH(req('meetings/c1', { method: 'PATCH', body: { title: 'x' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(updateMeeting).not.toHaveBeenCalled()
  })

  it('DELETE is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await DELETE(req('meetings/c1', { method: 'DELETE' }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(cancelMeeting).not.toHaveBeenCalled()
  })

  it('updates a meeting', async () => {
    vi.mocked(updateMeeting).mockResolvedValue({ id: 'c1' } as any)
    const res = await PATCH(req('meetings/c1', { method: 'PATCH', body: { title: 'x' } }), ctx)
    expect(await res.json()).toEqual({ meeting: { id: 'c1' } })
    expect(updateMeeting).toHaveBeenCalledWith('a1', 'c1', { title: 'x' })
  })

  it('cancels a meeting, and 403s for a non-organiser', async () => {
    expect((await DELETE(req('meetings/c1', { method: 'DELETE' }), ctx)).status).toBe(200)
    const { TeamHubError } = await import('@/lib/team-hub/types')
    vi.mocked(cancelMeeting).mockRejectedValue(new TeamHubError(403, 'Only the organiser can change a meeting'))
    expect((await DELETE(req('meetings/c1', { method: 'DELETE' }), ctx)).status).toBe(403)
  })
})
