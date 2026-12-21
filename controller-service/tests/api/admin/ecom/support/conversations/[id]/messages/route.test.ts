import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const svc = vi.hoisted(() => ({ postTeamMessage: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/service', () => svc)
const store = vi.hoisted(() => ({ getConversation: vi.fn<(...a: any[]) => any>(), listMessagesPage: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/conversations/[id]/messages/route'

const ID = '11111111-1111-4111-8111-111111111111'
const admin = { controllerUserId: 'c-1', name: 'Asha Team', email: 'asha@jeffistores.in', role: 'owner' }
const send = (body: unknown, id = ID) =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) })
const result = (status = 'sent', error: string | null = null) => ({
  message: { id: 'm-1', status, error },
  conversation: { id: ID, channel: 'whatsapp' },
})

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  svc.postTeamMessage.mockResolvedValue(result())
  store.getConversation.mockResolvedValue({ id: ID })
  store.listMessagesPage.mockResolvedValue({ messages: [{ id: 'm-1' }], hasMore: false, nextCursor: null })
})

describe('GET /conversations/[id]/messages', () => {
  const get = (query = '', id = ID) => GET(new NextRequest(`http://localhost/x${query}`), { params: Promise.resolve({ id }) })
  const CURSOR = '22222222-2222-4222-8222-222222222222'

  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.listMessagesPage).not.toHaveBeenCalled()
  })

  it('pages back from a cursor, and defaults to the newest page', async () => {
    const res = await get(`?limit=20&before=${CURSOR}`)
    expect(await res.json()).toEqual({ messages: [{ id: 'm-1' }], hasMore: false, nextCursor: null })
    expect(store.listMessagesPage).toHaveBeenCalledWith(ID, { before: CURSOR, limit: 20 })
    await get()
    expect(store.listMessagesPage).toHaveBeenLastCalledWith(ID, { before: null, limit: 50 })
  })

  it('400s on a bad cursor; 404s for a bad or unknown id', async () => {
    expect((await get('?before=nope')).status).toBe(400)
    expect((await get('', 'nope')).status).toBe(404)
    store.getConversation.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
    expect(store.listMessagesPage).not.toHaveBeenCalled()
  })
})

describe('POST /conversations/[id]/messages', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await send({ body: 'hi' })).status).toBe(401)
    expect(svc.postTeamMessage).not.toHaveBeenCalled()
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
  })

  it.each([[{}], [{ body: '   ' }], [{ body: 'x'.repeat(4001) }], [{ body: 'hi', kind: 'sms' }], [{ body: 'hi', aiDrafted: 'yes' }], ['not json']])('400s for a bad body %#', async body => {
    expect((await send(body)).status).toBe(400)
    expect(svc.postTeamMessage).not.toHaveBeenCalled()
  })

  it('accepts a body of exactly 4000 chars', async () => {
    expect((await send({ body: 'x'.repeat(4000) })).status).toBe(201)
  })

  it('404s for a bad uuid and when the service finds no conversation', async () => {
    expect((await send({ body: 'hi' }, 'nope')).status).toBe(404)
    expect(svc.postTeamMessage).not.toHaveBeenCalled()
    svc.postTeamMessage.mockResolvedValue(null)
    expect((await send({ body: 'hi' })).status).toBe(404)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('sends a reply (201) and audits status and channel', async () => {
    svc.postTeamMessage.mockResolvedValue(result('failed', 'window closed'))
    const res = await send({ body: '  hello  ', aiDrafted: true })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual(result('failed', 'window closed'))
    expect(svc.postTeamMessage).toHaveBeenCalledWith({ conversationId: ID, kind: 'message', body: 'hello', authorId: 'c-1', authorName: 'Asha Team', aiDrafted: true })
    expect(audit.controllerAudit).toHaveBeenCalledTimes(1)
    const a = audit.controllerAudit.mock.calls[0][0]
    expect(a).toMatchObject({ actorId: 'c-1', actorEmail: 'asha@jeffistores.in', action: 'send', entityType: 'owner_support_conversation', entityId: ID })
    expect(a.metadata).toEqual({ messageId: 'm-1', channel: 'whatsapp', status: 'failed', error: 'window closed', aiDrafted: true, source: 'support' })
    expect(a.summary).toBe('Support reply by whatsapp: failed')
  })

  it('records aiDrafted false when not sent', async () => {
    await send({ body: 'hi' })
    expect(audit.controllerAudit.mock.calls[0][0].metadata.aiDrafted).toBe(false)
  })

  it('posts a note without auditing', async () => {
    const res = await send({ body: 'internal', kind: 'note' })
    expect(res.status).toBe(201)
    expect(svc.postTeamMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'note', body: 'internal' }))
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })
})
