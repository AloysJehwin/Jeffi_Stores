import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const store = vi.hoisted(() => ({
  getConversation: vi.fn<(...a: any[]) => any>(),
  listMessages: vi.fn<(...a: any[]) => any>(),
  listMessagesPage: vi.fn<(...a: any[]) => any>(),
  markRead: vi.fn<(...a: any[]) => any>(),
  tenantExists: vi.fn<(...a: any[]) => any>(),
  updateConversation: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/store', () => store)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { GET, PATCH } from '@controller/app/api/(admin)/admin/ecom/support/conversations/[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const TID = '22222222-2222-4222-8222-222222222222'
const AID = '33333333-3333-4333-8333-333333333333'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const url = 'http://localhost/api/admin/ecom/support/conversations/x'
const patch = (body: unknown, id = ID) => PATCH(new NextRequest(url, { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const before = { id: ID, status: 'open', assigneeId: null, tenantId: null, unread: 0 }

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue({ controllerUserId: 'c-1', name: 'Asha Team', email: 'asha@jeffistores.in', role: 'owner' })
  store.getConversation.mockResolvedValue({ ...before, unread: 2 })
  store.listMessages.mockResolvedValue([{ id: 'm-1' }])
  store.tenantExists.mockResolvedValue(true)
  store.updateConversation.mockResolvedValue({ id: ID, status: 'resolved' })
})

describe('GET conversation', () => {
  it('passes the gate refusal through', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(new NextRequest(url), ctx())).status).toBe(401)
    expect(store.getConversation).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and a missing conversation', async () => {
    expect((await GET(new NextRequest(url), ctx('nope'))).status).toBe(404)
    expect(store.getConversation).not.toHaveBeenCalled()
    store.getConversation.mockResolvedValue(null)
    expect((await GET(new NextRequest(url), ctx())).status).toBe(404)
    expect(store.listMessages).not.toHaveBeenCalled()
  })

  it('marks read when unread and returns unread 0 with the messages', async () => {
    const res = await GET(new NextRequest(url), ctx())
    expect(await res.json()).toEqual({ conversation: { ...before, unread: 0 }, messages: [{ id: 'm-1' }] })
    expect(store.markRead).toHaveBeenCalledWith(ID)
    expect(store.listMessages).toHaveBeenCalledWith(ID)
  })

  it('answers the newest page with ?limit, and 400s on a bad cursor', async () => {
    store.listMessagesPage.mockResolvedValue({ messages: [{ id: 'm-2' }], hasMore: true, nextCursor: 'm-2' })
    const res = await GET(new NextRequest(`${url}?limit=50`), ctx())
    expect(await res.json()).toEqual({ conversation: { ...before, unread: 0 }, messages: [{ id: 'm-2' }], hasMore: true, nextCursor: 'm-2' })
    expect(store.listMessagesPage).toHaveBeenCalledWith(ID, { before: null, limit: 50 })
    expect(store.listMessages).not.toHaveBeenCalled()
    expect((await GET(new NextRequest(`${url}?limit=50&before=nope`), ctx())).status).toBe(400)
  })

  it('does not mark read when nothing is unread', async () => {
    store.getConversation.mockResolvedValue(before)
    const res = await GET(new NextRequest(url), ctx())
    expect(res.status).toBe(200)
    expect(store.markRead).not.toHaveBeenCalled()
  })
})

describe('PATCH conversation', () => {
  it('passes the gate refusal through (manage)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await patch({ status: 'resolved' })).status).toBe(401)
    expect(store.updateConversation).not.toHaveBeenCalled()
    expect(gate.supportGate.mock.calls[0][1]).toBe('manage')
  })

  it.each([[{}], [{ status: 'closed' }], [{ assigneeId: 'x' }], [{ tenantId: 'x' }], ['not json']])('400s for a bad body %#', async body => {
    expect((await patch(body)).status).toBe(400)
    expect(store.updateConversation).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and a missing conversation', async () => {
    expect((await patch({ status: 'resolved' }, 'nope')).status).toBe(404)
    store.getConversation.mockResolvedValue(null)
    expect((await patch({ status: 'resolved' })).status).toBe(404)
    expect(store.updateConversation).not.toHaveBeenCalled()
  })

  it('400s when the store does not exist', async () => {
    store.tenantExists.mockResolvedValue(false)
    const res = await patch({ tenantId: TID })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Store not found' })
    expect(store.tenantExists).toHaveBeenCalledWith(TID)
    expect(store.updateConversation).not.toHaveBeenCalled()
  })

  it('updates and audits the diff of what changed', async () => {
    store.getConversation.mockResolvedValue({ ...before, assigneeId: AID, tenantId: TID })
    const res = await patch({ status: 'resolved', assigneeId: null, tenantId: null })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ conversation: { id: ID, status: 'resolved' } })
    expect(store.updateConversation).toHaveBeenCalledWith(ID, { status: 'resolved', assigneeId: null, tenantId: null })
    expect(store.tenantExists).not.toHaveBeenCalled()
    const a = audit.controllerAudit.mock.calls[0][0]
    expect(a).toMatchObject({ actorId: 'c-1', actorEmail: 'asha@jeffistores.in', action: 'update', entityType: 'owner_support_conversation', entityId: ID })
    expect(a.metadata.diff).toEqual({
      status: { from: 'open', to: 'resolved' },
      assigneeId: { from: AID, to: null },
      tenantId: { from: TID, to: null },
    })
    expect(a.summary).toContain('status, assigneeId, tenantId')
  })

  it('only diffs the fields sent', async () => {
    await patch({ assigneeId: AID })
    expect(audit.controllerAudit.mock.calls[0][0].metadata.diff).toEqual({ assigneeId: { from: null, to: AID } })
  })
})
