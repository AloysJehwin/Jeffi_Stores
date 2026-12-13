import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/pins', () => ({ listPins: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/channels/[id]/pins/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listPins } from '@/lib/team-hub/pins'
import { TeamHubError } from '@/lib/team-hub/types'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'x1' }) }
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

describe('GET team-hub/channels/[id]/pins', () => {
  it('is gated on team_hub:read', async () => {
    denied(403)
    expect((await GET(req('channels/x1/pins'), ctx)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(listPins).not.toHaveBeenCalled()
  })

  it('lists the pinned messages', async () => {
    vi.mocked(listPins).mockResolvedValue([{ id: 'm1' }] as any)
    expect(await (await GET(req('channels/x1/pins'), ctx)).json()).toEqual({ messages: [{ id: 'm1' }] })
    expect(listPins).toHaveBeenCalledWith('a1', 'x1')
  })

  it('404s for a channel the member is not in', async () => {
    vi.mocked(listPins).mockRejectedValue(new TeamHubError(404, 'Channel not found'))
    expect((await GET(req('channels/x1/pins'), ctx)).status).toBe(404)
  })
})
