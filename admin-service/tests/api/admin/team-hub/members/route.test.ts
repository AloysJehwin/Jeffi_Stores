import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/directory', () => ({ listMembers: vi.fn() }))

import { GET } from '@admin/app/api/(admin)/admin/team-hub/members/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listMembers } from '@/lib/team-hub/directory'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/members', () => {
  it('GET is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('members'))
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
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
