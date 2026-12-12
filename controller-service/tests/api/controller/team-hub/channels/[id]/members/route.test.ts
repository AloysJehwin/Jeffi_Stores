import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ addMembers: vi.fn(), removeMember: vi.fn() }))

import { POST, DELETE } from '@controller/app/api/(controller)/controller/team-hub/channels/[id]/members/route'
import { requireController } from '@/lib/controller-auth/gate'
import { addMembers, removeMember } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/channels/[id]/members', () => {
  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('channels/c1/members', { method: 'POST', body: { adminIds: [U] } }), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(addMembers).not.toHaveBeenCalled()
  })

  it('DELETE is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await DELETE(req('channels/c1/members', { method: 'DELETE' }), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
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
