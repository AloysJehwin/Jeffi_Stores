import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/forward', () => ({ forwardMessage: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/messages/[id]/forward/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { forwardMessage } from '@/lib/team-hub/forward'
import { TeamHubError } from '@/lib/team-hub/types'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'x1' }) }
const U = '11111111-1111-4111-8111-111111111111'
const denied = (status: number) => vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'no' }, { status }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: ['orders:read'] } as any)
})

const post = (body: unknown) => POST(req('messages/x1/forward', { method: 'POST', body }), ctx)

describe('POST team-hub/messages/[id]/forward', () => {
  it('is gated on team_hub:write', async () => {
    denied(403)
    expect((await post({ channelIds: [U] })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(forwardMessage).not.toHaveBeenCalled()
  })

  it('400s on a bad id, more than 10 targets and a long note', async () => {
    expect((await post({ channelIds: ['x'] })).status).toBe(400)
    expect((await post({ channelIds: Array.from({ length: 11 }, () => U) })).status).toBe(400)
    expect((await post({ adminIds: [U], note: 'x'.repeat(1001) })).status).toBe(400)
    expect(forwardMessage).not.toHaveBeenCalled()
  })

  it('forwards (201) and returns the channels', async () => {
    vi.mocked(forwardMessage).mockResolvedValue(['c1', 'c2'])
    const res = await post({ channelIds: [U], adminIds: [U], note: 'fyi' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ channelIds: ['c1', 'c2'] })
    expect(forwardMessage).toHaveBeenCalledWith('a1', 'x1', { channelIds: [U], adminIds: [U], note: 'fyi' })
  })

  it('passes a lib error status through', async () => {
    vi.mocked(forwardMessage).mockRejectedValue(new TeamHubError(404, 'Channel not found'))
    expect((await post({ channelIds: [U] })).status).toBe(404)
  })
})
