import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ updateMeeting: vi.fn(), cancelMeeting: vi.fn() }))

import { PATCH, DELETE } from '@controller/app/api/(controller)/controller/team-hub/meetings/[id]/route'
import { requireController } from '@/lib/controller-auth/gate'
import { updateMeeting, cancelMeeting } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/meetings/[id]', () => {
  it('PATCH is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await PATCH(req('meetings/c1', { method: 'PATCH', body: { title: 'x' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(updateMeeting).not.toHaveBeenCalled()
  })

  it('DELETE is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await DELETE(req('meetings/c1', { method: 'DELETE' }), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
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
