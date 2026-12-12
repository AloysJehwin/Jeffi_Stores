import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/team-hub/messages', () => ({ listMessages: vi.fn(), postMessage: vi.fn(), presignAttachments: vi.fn() }))

import { GET, POST } from '@admin/app/api/(admin)/admin/team-hub/channels/[id]/messages/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listMessages, postMessage, presignAttachments } from '@/lib/team-hub/messages'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/admin/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [] } as any)
})

describe('team-hub/channels/[id]/messages', () => {
  it('GET is gated on team_hub:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('channels/c1/messages'), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:read')
    expect(listMessages).not.toHaveBeenCalled()
  })

  it('POST is gated on team_hub:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'hi' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'team_hub:write')
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('pages messages with the cursors', async () => {
    vi.mocked(listMessages).mockResolvedValue({ messages: [], hasMore: false })
    await GET(req(`channels/c1/messages?before=${U}&limit=10`), ctx)
    expect(listMessages).toHaveBeenCalledWith('a1', 'c1', { before: U, after: undefined, threadRootId: undefined, limit: 10 })
  })

  it('400s on a bad cursor', async () => {
    expect((await GET(req('channels/c1/messages?after=x'), ctx)).status).toBe(400)
  })

  it('posts a message (201) with signed attachment links', async () => {
    vi.mocked(postMessage).mockResolvedValue({ id: 'm1' } as any)
    vi.mocked(presignAttachments).mockResolvedValue([{ id: 'm1', signed: true }] as any)
    const res = await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'hi', threadRootId: U } }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ message: { id: 'm1', signed: true } })
    expect(postMessage).toHaveBeenCalledWith('a1', 'c1', { body: 'hi', threadRootId: U })
  })

  it('400s on a message over the limit', async () => {
    expect((await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'x'.repeat(4001) } }), ctx)).status).toBe(400)
  })
})
