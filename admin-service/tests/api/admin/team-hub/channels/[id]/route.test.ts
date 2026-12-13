import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/channels', () => ({ listChannels: vi.fn(), updateGroup: vi.fn() }))

import { GET, PATCH } from '@admin/app/api/(admin)/admin/team-hub/channels/[id]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listChannels, updateGroup } from '@/lib/team-hub/channels'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/channels/[id]', () => {
  it('GET is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('channels/c1'), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(listChannels).not.toHaveBeenCalled()
  })

  it('PATCH is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await PATCH(req('channels/c1', { method: 'PATCH', body: { muted: true } }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(updateGroup).not.toHaveBeenCalled()
  })

  it('returns the channel, or 404 when the caller is not in it', async () => {
    vi.mocked(listChannels).mockResolvedValue([{ id: 'c1', name: 'Ops' }] as any)
    expect(await (await GET(req('channels/c1'), ctx)).json()).toEqual({ channel: { id: 'c1', name: 'Ops' } })
    vi.mocked(listChannels).mockResolvedValue([])
    expect((await GET(req('channels/c1'), ctx)).status).toBe(404)
  })

  it('patches the channel', async () => {
    const res = await PATCH(req('channels/c1', { method: 'PATCH', body: { muted: true, name: 'New' } }), ctx)
    expect(res.status).toBe(200)
    expect(updateGroup).toHaveBeenCalledWith('c1', 'a1', { muted: true, name: 'New' })
  })

  it('400s on a bad patch', async () => {
    expect((await PATCH(req('channels/c1', { method: 'PATCH', body: { name: '' } }), ctx)).status).toBe(400)
  })
})
