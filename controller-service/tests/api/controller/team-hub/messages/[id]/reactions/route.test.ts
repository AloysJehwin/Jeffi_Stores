import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ toggleReaction: vi.fn() }))

import { POST } from '@controller/app/api/(controller)/controller/team-hub/messages/[id]/reactions/route'
import { requireController } from '@/lib/controller-auth/gate'
import { toggleReaction } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/messages/[id]/reactions', () => {
  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('messages/c1/reactions', { method: 'POST', body: { emoji: 'x' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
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
