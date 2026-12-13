import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/channels', () => ({ addMembers: vi.fn(), removeMember: vi.fn() }))

import { POST, DELETE } from '@admin/app/api/(admin)/admin/team-hub/channels/[id]/members/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addMembers, removeMember } from '@/lib/team-hub/channels'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/channels/[id]/members', () => {
  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('channels/c1/members', { method: 'POST', body: { adminIds: [U] } }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(addMembers).not.toHaveBeenCalled()
  })

  it('DELETE is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await DELETE(req('channels/c1/members', { method: 'DELETE' }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(removeMember).not.toHaveBeenCalled()
  })

  it('adds members', async () => {
    const res = await POST(req('channels/c1/members', { method: 'POST', body: { adminIds: [U] } }), ctx)
    expect(res.status).toBe(200)
    expect(addMembers).toHaveBeenCalledWith('c1', 'a1', [U])
  })

  it('removes the named member, or the caller when none is named', async () => {
    await DELETE(req(`channels/c1/members?adminId=${U}`, { method: 'DELETE' }), ctx)
    expect(removeMember).toHaveBeenCalledWith('c1', 'a1', U)
    await DELETE(req('channels/c1/members', { method: 'DELETE' }), ctx)
    expect(removeMember).toHaveBeenLastCalledWith('c1', 'a1', 'a1')
  })

  it('400s on a bad member id', async () => {
    expect((await DELETE(req('channels/c1/members?adminId=x', { method: 'DELETE' }), ctx)).status).toBe(400)
  })
})
