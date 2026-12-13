import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ listMembers: vi.fn() }))

import { GET } from '@controller/app/api/(controller)/controller/team-hub/members/route'
import { requireController } from '@/lib/controller-auth/gate'
import { listMembers } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/members', () => {
  it('GET is gated on collab:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('members'))
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:read')
    expect(listMembers).not.toHaveBeenCalled()
  })

  it('lists members with the caller id', async () => {
    vi.mocked(listMembers).mockResolvedValue([{ adminId: 'a2', online: true }] as any)
    expect(await (await GET(req('members'))).json()).toEqual({ members: [{ adminId: 'a2', online: true }], me: 'a1' })
  })

  it('500s on a database failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(listMembers).mockRejectedValue(new Error('db'))
    expect((await GET(req('members'))).status).toBe(500)
  })
})
