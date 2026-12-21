import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)
const deliver = vi.hoisted(() => ({ addNote: vi.fn<(...a: any[]) => any>(), sendText: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/deliver', () => deliver)
const store = vi.hoisted(() => ({ getConversationRow: vi.fn<(...a: any[]) => any>(), messagesPage: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/store', () => store)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/team-whatsapp/conversations/[id]/messages/route'

const ID = '11111111-1111-4111-8111-111111111111'
const CURSOR = '22222222-2222-4222-8222-222222222222'
const admin = { controllerUserId: 'c-1', name: 'Asha', email: 'asha@jeffistores.in', role: 'support' }
const MSG = { id: 'm-1', kind: 'text', status: 'sent', error: null }
const get = (query = '', id = ID) => GET(new NextRequest(`http://localhost/x${query}`), { params: Promise.resolve({ id }) })
const send = (body: unknown, id = ID) =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), { params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  gate.supportGate.mockResolvedValue(admin)
  store.getConversationRow.mockResolvedValue({ id: ID })
  store.messagesPage.mockResolvedValue({ messages: [MSG], hasMore: false, nextCursor: null })
  deliver.sendText.mockResolvedValue({ ok: true, message: MSG })
  deliver.addNote.mockResolvedValue({ id: 'n-1', kind: 'note' })
})

describe('GET /team-whatsapp/conversations/[id]/messages', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(store.messagesPage).not.toHaveBeenCalled()
  })

  it('pages back from a cursor, and defaults to the newest page', async () => {
    expect(await (await get(`?limit=20&before=${CURSOR}`)).json()).toEqual({ messages: [MSG], hasMore: false, nextCursor: null })
    expect(store.messagesPage).toHaveBeenCalledWith(ID, { before: CURSOR, limit: 20 })
    await get()
    expect(store.messagesPage).toHaveBeenLastCalledWith(ID, { before: null, limit: 50 })
  })

  it('400s on a bad cursor; 404s for a bad or unknown id', async () => {
    expect((await get('?before=nope')).status).toBe(400)
    expect((await get('', 'nope')).status).toBe(404)
    store.getConversationRow.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
    expect(store.messagesPage).not.toHaveBeenCalled()
  })
})

describe('POST /team-whatsapp/conversations/[id]/messages', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Forbidden' }, { status: 403 }))
    expect((await send({ body: 'hi' })).status).toBe(403)
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
    expect(deliver.sendText).not.toHaveBeenCalled()
  })

  it('sends a reply as the member, audited', async () => {
    const res = await send({ body: ' Hello ' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ message: MSG })
    expect(deliver.sendText).toHaveBeenCalledWith(ID, { id: 'c-1', name: 'Asha' }, 'Hello')
    expect(audit.controllerAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'send', entityType: 'team_wa_conversation', entityId: ID }))
  })

  it('a note is stored, never sent', async () => {
    const res = await send({ kind: 'note', body: 'call back at 5' })
    expect(res.status).toBe(201)
    expect(deliver.addNote).toHaveBeenCalledWith(ID, { id: 'c-1', name: 'Asha' }, 'call back at 5')
    expect(deliver.sendText).not.toHaveBeenCalled()
  })

  it('a blocked chat answers 409 with the code; a missing one 404', async () => {
    for (const code of ['no_number', 'no_consent', 'opted_out', 'suppressed']) {
      deliver.sendText.mockResolvedValueOnce({ ok: false, code })
      const res = await send({ body: 'hi' })
      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe(code)
    }
    deliver.sendText.mockResolvedValueOnce({ ok: false, code: 'not_found' })
    expect((await send({ body: 'hi' })).status).toBe(404)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('400s an empty body or an unknown kind; 404s a bad id', async () => {
    expect((await send({ body: '  ' })).status).toBe(400)
    expect((await send({ kind: 'template', body: 'x' })).status).toBe(400)
    expect((await send({ body: 'x' }, 'nope')).status).toBe(404)
  })
})
