import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ listChannels: vi.fn(), openDm: vi.fn(), createGroup: vi.fn() }))

import { GET, POST } from '@controller/app/api/(controller)/controller/team-hub/channels/route'
import { requireController } from '@/lib/controller-auth/gate'
import { listChannels, openDm, createGroup } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/channels', () => {
  it('GET is gated on collab:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('channels'))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:read')
    expect(listChannels).not.toHaveBeenCalled()
  })

  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('channels', { method: 'POST', body: { kind: 'dm', memberId: U } }))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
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
