import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/messages', () => ({ toggleReaction: vi.fn() }))

import { POST } from '@admin/app/api/(admin)/admin/team-hub/messages/[id]/reactions/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { toggleReaction } from '@/lib/team-hub/messages'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/messages/[id]/reactions', () => {
  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('messages/c1/reactions', { method: 'POST', body: { emoji: 'x' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(toggleReaction).not.toHaveBeenCalled()
  })

  it('toggles a reaction', async () => {
    vi.mocked(toggleReaction).mockResolvedValue({ x: ['a1'] })
    const res = await POST(req('messages/c1/reactions', { method: 'POST', body: { emoji: 'x' } }), ctx)
    expect(await res.json()).toEqual({ reactions: { x: ['a1'] } })
    expect(toggleReaction).toHaveBeenCalledWith('a1', 'c1', 'x')
  })

  it('400s without an emoji', async () => {
    expect((await POST(req('messages/c1/reactions', { method: 'POST', body: {} }), ctx)).status).toBe(400)
  })
})
