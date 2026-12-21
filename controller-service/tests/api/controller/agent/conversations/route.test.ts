import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const h = vi.hoisted(() => ({ session: { userId: 'u1', role: 'viewer', sessionId: 's1' } as any, scope: undefined as unknown }))
vi.mock('@/lib/controller-auth/gate', () => ({
  requireController: vi.fn(async (_req: unknown, scope: unknown) => {
    h.scope = scope
    return h.session ?? NextResponse.json({ error: 'Sign in to the controller.' }, { status: 401 })
  }),
}))
vi.mock('@controller/lib/controller-agent/conversations', () => ({
  listConversations: vi.fn(async () => [{ id: 'c1', title: 'Stores', shared: false, last_message_at: 'now', message_count: 2, channel: 'web' }]),
  updateConversation: vi.fn(async (_u: string, id: string) => id !== 'missing'),
  deleteConversation: vi.fn(async (_u: string, id: string) => id !== 'missing'),
  ownsConversation: vi.fn(async (_u: string, id: string) => id === 'mine'),
  conversationExists: vi.fn(async (id: string) => id === 'theirs'),
  conversationTitle: vi.fn(async () => 'Stores'),
  listMessages: vi.fn(async () => [{ id: 'm1', role: 'user', content: 'hi' }]),
  messagesPage: vi.fn(async () => ({ messages: [{ id: 'm2', role: 'assistant', content: 'yo' }], hasMore: true, nextCursor: 'm2' })),
}))

import { GET } from '@controller/app/api/(controller)/controller/agent/conversations/route'
import { PATCH, DELETE } from '@controller/app/api/(controller)/controller/agent/conversations/[id]/route'
import { GET as GET_MESSAGES } from '@controller/app/api/(controller)/controller/agent/conversations/[id]/messages/route'
import { listConversations, messagesPage } from '@controller/lib/controller-agent/conversations'

const url = 'http://controller.localhost/api/controller/agent/conversations'
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  h.session = { userId: 'u1', role: 'viewer', sessionId: 's1' }
})

describe('GET /api/controller/agent/conversations', () => {
  it('needs a session, then lists the member’s own chats with preview', async () => {
    h.session = null
    expect((await GET(new NextRequest(url))).status).toBe(401)
    h.session = { userId: 'u1', role: 'viewer', sessionId: 's1' }
    const res = await GET(new NextRequest(`${url}?limit=5`))
    expect(h.scope).toBe('overview:read')
    expect(listConversations).toHaveBeenCalledWith('u1', 5)
    expect((await res.json()).items[0]).toMatchObject({ id: 'c1', preview: 'Stores' })
  })
})

describe('PATCH/DELETE /api/controller/agent/conversations/[id]', () => {
  it('renames and deletes the member’s chat', async () => {
    expect(await (await PATCH(new NextRequest(`${url}/c1`, { method: 'PATCH', body: JSON.stringify({ title: 'New' }) }), ctx('c1'))).json()).toEqual({ ok: true })
    expect(await (await DELETE(new NextRequest(`${url}/c1`, { method: 'DELETE' }), ctx('c1'))).json()).toEqual({ ok: true })
  })

  it('answers 404 for a chat that is not theirs', async () => {
    expect((await PATCH(new NextRequest(`${url}/missing`, { method: 'PATCH', body: '{}' }), ctx('missing'))).status).toBe(404)
    expect((await DELETE(new NextRequest(`${url}/missing`, { method: 'DELETE' }), ctx('missing'))).status).toBe(404)
  })
})

describe('GET /api/controller/agent/conversations/[id]/messages', () => {
  it('returns the messages of an owned chat, private and writable', async () => {
    const res = await GET_MESSAGES(new NextRequest(`${url}/mine/messages`), ctx('mine'))
    expect(await res.json()).toEqual({ messages: [{ id: 'm1', role: 'user', content: 'hi' }], title: 'Stores', shared: false, readOnly: false, ownerName: null })
  })

  it('answers one page with ?limit and ?before, and 400s on a bad cursor', async () => {
    const cursor = '11111111-1111-4111-8111-111111111111'
    const res = await GET_MESSAGES(new NextRequest(`${url}/mine/messages?limit=20&before=${cursor}`), ctx('mine'))
    expect(await res.json()).toEqual({ messages: [{ id: 'm2', role: 'assistant', content: 'yo' }], hasMore: true, nextCursor: 'm2', title: 'Stores', shared: false, readOnly: false, ownerName: null })
    expect(messagesPage).toHaveBeenCalledWith('mine', { before: cursor, limit: 20 })
    expect((await GET_MESSAGES(new NextRequest(`${url}/mine/messages?limit=20&before=nope`), ctx('mine'))).status).toBe(400)
  })

  it('403 for someone else’s chat, 404 for none', async () => {
    expect((await GET_MESSAGES(new NextRequest(`${url}/theirs/messages`), ctx('theirs'))).status).toBe(403)
    expect((await GET_MESSAGES(new NextRequest(`${url}/none/messages`), ctx('none'))).status).toBe(404)
  })
})
