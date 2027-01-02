import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/controller-auth/gate', () => ({ requireController: vi.fn() }))
vi.mock('@controller/lib/team-hub', () => ({ listMessages: vi.fn(), postMessage: vi.fn(), clearChannel: vi.fn() }))

import { DELETE, GET, POST } from '@controller/app/api/(controller)/controller/team-hub/channels/[id]/messages/route'
import { requireController } from '@/lib/controller-auth/gate'
import { clearChannel, listMessages, postMessage } from '@controller/lib/team-hub'

const req = (url: string, init?: { method?: string; body?: unknown }) =>
  new NextRequest(`http://localhost/api/controller/team-hub/${url}`, { method: init?.method ?? 'GET', ...(init?.body !== undefined ? { body: JSON.stringify(init.body), headers: { 'content-type': 'application/json' } } : {}) })
const ctx = { params: Promise.resolve({ id: 'c1' }) }
const U = '11111111-1111-4111-8111-111111111111'

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'manager' } as any)
})

describe('team-hub/channels/[id]/messages', () => {
  it('GET is gated on collab:read', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await GET(req('channels/c1/messages'), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:read')
    expect(listMessages).not.toHaveBeenCalled()
  })

  it('POST is gated on collab:write', async () => {
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    const res = await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'hi' } }), ctx)
    expect(res.status).toBe(403)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('pages messages with the cursors', async () => {
    vi.mocked(listMessages).mockResolvedValue({ messages: [], hasMore: false, hasNewer: false, nextCursor: null })
    await GET(req(`channels/c1/messages?before=${U}&limit=10`), ctx)
    expect(listMessages).toHaveBeenCalledWith('a1', 'c1', { before: U, after: undefined, threadRootId: undefined, limit: 10 })
  })

  it('400s on a bad cursor', async () => {
    expect((await GET(req('channels/c1/messages?after=x'), ctx)).status).toBe(400)
  })

  it('posts a message (201) with keyed attachments', async () => {
    vi.mocked(postMessage).mockResolvedValue({ id: 'm1' } as any)
    const attachments = [{ key: `controller-team-hub/a1/${U}.png`, name: 'a.png', voice: false }]
    const res = await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'hi', threadRootId: U, attachments } }), ctx)
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ message: { id: 'm1' } })
    expect(postMessage).toHaveBeenCalledWith('a1', 'c1', { body: 'hi', threadRootId: U, attachments })
  })

  it('400s on more than 10 attachments', async () => {
    const attachments = Array.from({ length: 11 }, () => ({ key: 'k', name: 'a.png' }))
    expect((await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'hi', attachments } }), ctx)).status).toBe(400)
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('400s on a message over the limit', async () => {
    expect((await POST(req('channels/c1/messages', { method: 'POST', body: { body: 'x'.repeat(4001) } }), ctx)).status).toBe(400)
  })

  it('DELETE clears the member\'s own messages, or everyone\'s with the say an owner has', async () => {
    const clear = (body: unknown) => DELETE(req('channels/c1/messages', { method: 'DELETE', body }), ctx)
    expect((await clear({ what: 'mine' })).status).toBe(200)
    expect(requireController).toHaveBeenCalledWith(expect.anything(), 'collab:write')
    expect(clearChannel).toHaveBeenLastCalledWith('a1', 'c1', 'mine', false)
    vi.mocked(requireController).mockResolvedValue({ userId: 'a1', role: 'administrator' } as any)
    expect((await clear({ what: 'all' })).status).toBe(200)
    expect(clearChannel).toHaveBeenLastCalledWith('a1', 'c1', 'all', true)
  })

  it('DELETE is gated and wants to know what to delete', async () => {
    expect((await DELETE(req('channels/c1/messages', { method: 'DELETE', body: {} }), ctx)).status).toBe(400)
    vi.mocked(requireController).mockResolvedValue(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await DELETE(req('channels/c1/messages', { method: 'DELETE', body: { what: 'all' } }), ctx)).status).toBe(403)
    expect(clearChannel).not.toHaveBeenCalled()
  })
})
