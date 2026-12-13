import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/channels', () => ({ listChannels: vi.fn(), openDm: vi.fn(), createGroup: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/team-hub/channels/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listChannels, openDm, createGroup } from '@/lib/team-hub/channels'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/channels', () => {
  it('GET is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('channels'))
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(listChannels).not.toHaveBeenCalled()
  })

  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('channels', { method: 'POST', body: { kind: 'dm', memberId: U } }))
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(openDm).not.toHaveBeenCalled()
  })

  it('lists the caller\'s channels', async () => {
    vi.mocked(listChannels).mockResolvedValue([{ id: 'c1' }] as any)
    const res = await GET(req('channels'))
    expect(await res.json()).toEqual({ channels: [{ id: 'c1' }] })
    expect(listChannels).toHaveBeenCalledWith('a1')
  })

  it('opens a DM', async () => {
    vi.mocked(openDm).mockResolvedValue({ channelId: 'c1', created: true })
    const res = await POST(req('channels', { method: 'POST', body: { kind: 'dm', memberId: U } }))
    expect(await res.json()).toEqual({ channelId: 'c1', created: true })
    expect(openDm).toHaveBeenCalledWith('a1', U)
  })

  it('creates a group (201)', async () => {
    vi.mocked(createGroup).mockResolvedValue('c9')
    const res = await POST(req('channels', { method: 'POST', body: { kind: 'group', name: 'Ops', memberIds: [U] } }))
    expect(res.status).toBe(201)
    expect(createGroup).toHaveBeenCalledWith('a1', { name: 'Ops', topic: undefined, memberIds: [U] })
  })

  it('400s on a bad body', async () => {
    expect((await POST(req('channels', { method: 'POST', body: { kind: 'dm', memberId: 'nope' } }))).status).toBe(400)
    expect(openDm).not.toHaveBeenCalled()
  })

  it('maps a TeamHubError to its status', async () => {
    const { TeamHubError } = await import('@/lib/team-hub/types')
    vi.mocked(openDm).mockRejectedValue(new TeamHubError(404, 'Member not found'))
    const res = await POST(req('channels', { method: 'POST', body: { kind: 'dm', memberId: U } }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Member not found' })
  })
})
