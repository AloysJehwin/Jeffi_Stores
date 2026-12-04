import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Typing, block, share and quick-reply routes: the gate, validation and the happy path each.

const m = vi.hoisted(() => ({
  send: vi.fn(),
  sendTyping: vi.fn(),
  postMessage: vi.fn(),
  takeChat: vi.fn(),
  blockUsers: vi.fn(),
  getTenantSender: vi.fn(),
  emitSession: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn(), authenticateAnyUser: vi.fn(), authenticateBusiness: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn() }))
vi.mock('@/lib/support/sessions', () => ({ getSessionRow: vi.fn(), getSessionDto: vi.fn(), emitSession: m.emitSession }))
vi.mock('@/lib/shared/whatsapp', () => ({ sendWhatsAppDirect: m.send, sendWhatsAppTyping: m.sendTyping }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/whatsapp/products', () => ({ takeChat: m.takeChat }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: vi.fn().mockResolvedValue('t1') }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ PLATFORM_TENANT_ID: 'platform', getTenantSender: m.getTenantSender }))
vi.mock('@/lib/messaging/meta-token', () => ({ reportMetaAuthError: vi.fn() }))
vi.mock('@/lib/messaging/meta-graph', () => ({
  MetaGraphError: class MetaGraphError extends Error {
    constructor(message: string, readonly status: number) {
      super(message)
    }
  },
  blockUsers: m.blockUsers,
}))

import * as typing from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/typing/route'
import * as block from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/block/route'
import * as share from '@admin/app/api/(admin)/admin/whatsapp/chats/[sessionId]/share/route'
import * as quickReplies from '@admin/app/api/(admin)/admin/whatsapp/quick-replies/route'
import * as quickReply from '@admin/app/api/(admin)/admin/whatsapp/quick-replies/[id]/route'

import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { query, queryOne, queryMany } from '@/lib/shared/db'
import { getSessionRow, getSessionDto } from '@/lib/support/sessions'

const SID = '11111111-1111-4111-8111-111111111111'
const RID = '22222222-2222-4222-8222-222222222222'
const PARAMS = { params: Promise.resolve({ sessionId: SID }) }
const RPARAMS = { params: Promise.resolve({ id: RID }) }

const req = (method: string, path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/admin/whatsapp/${path}`, { method, ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
const chatReq = (method: string, path: string, body?: unknown) => req(method, `chats/${SID}${path}`, body)
const admin = (scopes: string[]) => ({ adminId: 'admin-1', email: 'a@jeffi.in', role: 'admin', scopes })
const WRITE = ['whatsapp:read', 'whatsapp:write']
const open = () => new Date(Date.now() + 3600_000).toISOString()
const metaChat = (over: Record<string, unknown> = {}) => ({ id: SID, status: 'open', channel: 'whatsapp', wa_provider: 'meta', wa_audience: 'customer', contact_phone: '+919810000000', wa_window_expires_at: open(), ticket_number: 'SUP-1', ...over })

const LOC = { type: 'location', lat: 12.9, lng: 77.5, name: 'Shop' }
const CHAT_ROUTES: Array<[string, Record<string, any>, string, unknown]> = [
  ['typing', typing, '/typing', undefined],
  ['block', block, '/block', { blocked: true }],
  ['share', share, '/share', LOC],
]
const db = { name: 'Asha', support_language: 'en' }
const row = { id: RID, shortcut: 'hello', body: 'Hi', created_by: 'admin-1', updated_at: '2026-12-01T10:00:00.000Z' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(authenticateAdmin).mockResolvedValue(admin(WRITE) as any)
  vi.mocked(hasScope).mockImplementation(((_r: string, scopes: string[], scope: string) => scopes.includes(scope)) as any)
  vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
  vi.mocked(getSessionDto).mockResolvedValue({ id: SID, blocked: true } as any)
  vi.mocked(queryOne).mockResolvedValue(db as any)
  m.sendTyping.mockResolvedValue(true)
  m.send.mockResolvedValue('wamid.S1')
  m.takeChat.mockImplementation(async (s: any) => s)
  m.postMessage.mockImplementation(async (i: any) => ({ id: 'm1', text: i.text }))
  m.getTenantSender.mockResolvedValue({ provider: 'meta', sender: '+1', config: { access_token: 'tok', phone_number_id: 'pn1' } })
  m.blockUsers.mockResolvedValue(undefined)
})

describe.each(CHAT_ROUTES)('%s route gate', (_label, mod, path, body) => {
  it('401 without an admin', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await mod.POST(chatReq('POST', path, body), PARAMS)).status).toBe(401)
  })

  it('403 with whatsapp:read only', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    expect((await mod.POST(chatReq('POST', path, body), PARAMS)).status).toBe(403)
    expect(hasScope).toHaveBeenCalledWith('admin', expect.any(Array), 'whatsapp:write')
  })

  it('404 unless the chat is on the store number', async () => {
    vi.mocked(getSessionRow).mockResolvedValue(metaChat({ wa_provider: 'twilio' }) as any)
    expect((await mod.POST(chatReq('POST', path, body), PARAMS)).status).toBe(404)
  })
})

describe('POST typing', () => {
  it('reports whether it was sent, and the gate is passive', async () => {
    vi.mocked(queryOne).mockResolvedValue({ provider_sid: 'wamid.C1' } as any)
    const res = await typing.POST(chatReq('POST', '/typing'), PARAMS)
    expect(await res.json()).toEqual({ ok: true, sent: true })
    expect(m.sendTyping).toHaveBeenCalledWith('wamid.C1', 'customer')
    expect(vi.mocked(authenticateAdmin).mock.calls[0][1]).toEqual({ passive: true })
  })

  it('sent false with a closed window or no wamid', async () => {
    vi.mocked(getSessionRow).mockResolvedValue(metaChat({ wa_window_expires_at: new Date(Date.now() - 1000).toISOString() }) as any)
    expect(await (await typing.POST(chatReq('POST', '/typing'), PARAMS)).json()).toEqual({ ok: true, sent: false })
    vi.mocked(getSessionRow).mockResolvedValue(metaChat() as any)
    vi.mocked(queryOne).mockResolvedValue(null)
    expect(await (await typing.POST(chatReq('POST', '/typing'), PARAMS)).json()).toEqual({ ok: true, sent: false })
    expect(m.sendTyping).not.toHaveBeenCalled()
  })
})

describe('POST block', () => {
  it('400 for a body without blocked', async () => {
    expect((await block.POST(chatReq('POST', '/block', { nope: 1 }), PARAMS)).status).toBe(400)
  })

  it('blocks on Meta, stores it and answers with the chat', async () => {
    const res = await block.POST(chatReq('POST', '/block', { blocked: true }), PARAMS)
    expect(m.blockUsers).toHaveBeenCalledWith('pn1', 'tok', ['+919810000000'], true)
    expect(vi.mocked(query).mock.calls[0][0]).toContain('wa_contacts')
    expect(await res.json()).toEqual({ chat: { id: SID, blocked: true } })
  })

  it('unblock clears the record', async () => {
    await block.POST(chatReq('POST', '/block', { blocked: false }), PARAMS)
    expect(m.blockUsers).toHaveBeenCalledWith('pn1', 'tok', ['+919810000000'], false)
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['+919810000000', null, null])
  })

  it('a Meta rejection is a 502 with its message', async () => {
    const { MetaGraphError } = await import('@/lib/messaging/meta-graph')
    m.blockUsers.mockRejectedValue(new MetaGraphError('Rate limit', 429))
    const res = await block.POST(chatReq('POST', '/block', { blocked: true }), PARAMS)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Rate limit' })
  })
})

describe('POST share', () => {
  it('400 for an invalid pin or card list', async () => {
    expect((await share.POST(chatReq('POST', '/share', { type: 'location', lat: 200, lng: 0 }), PARAMS)).status).toBe(400)
    expect((await share.POST(chatReq('POST', '/share', { type: 'contacts', contacts: [] }), PARAMS)).status).toBe(400)
    expect((await share.POST(chatReq('POST', '/share', { nonsense: true }), PARAMS)).status).toBe(400)
  })

  it('sends the location through the gate and answers with the message', async () => {
    const res = await share.POST(chatReq('POST', '/share', LOC), PARAMS)
    expect(m.send.mock.calls[0][0].cloud).toMatchObject({ type: 'location', location: { latitude: 12.9, longitude: 77.5, name: 'Shop' } })
    expect(m.postMessage).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'admin-1', inbound: true, providerSid: 'wamid.S1' }))
    expect((await res.json()).message.id).toBe('m1')
  })

  it('sends contact cards', async () => {
    await share.POST(chatReq('POST', '/share', { type: 'contacts', contacts: [{ name: 'Asha', phones: ['+919811111111'] }] }), PARAMS)
    expect(m.send.mock.calls[0][0].cloud.type).toBe('contacts')
  })

  it('409 when the window is closed', async () => {
    vi.mocked(getSessionRow).mockResolvedValue(metaChat({ wa_window_expires_at: null }) as any)
    const res = await share.POST(chatReq('POST', '/share', LOC), PARAMS)
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('window_closed')
  })

  it('502 when WhatsApp did not take it', async () => {
    m.send.mockResolvedValue(null)
    const res = await share.POST(chatReq('POST', '/share', LOC), PARAMS)
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: 'Could not send on WhatsApp' })
  })
})

describe('quick replies', () => {
  it('GET needs only whatsapp:read and lists by shortcut', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    vi.mocked(queryMany).mockResolvedValue([row] as any)
    const res = await quickReplies.GET(req('GET', 'quick-replies'))
    expect(res.status).toBe(200)
    expect((await res.json()).replies[0]).toMatchObject({ id: RID, shortcut: 'hello', body: 'Hi' })
  })

  it('GET 401 / 403', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await quickReplies.GET(req('GET', 'quick-replies'))).status).toBe(401)
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['customers:read']) as any)
    expect((await quickReplies.GET(req('GET', 'quick-replies'))).status).toBe(403)
  })

  it.each([
    ['POST', () => quickReplies.POST(req('POST', 'quick-replies', { shortcut: 'a', body: 'b' }))],
    ['PATCH', () => quickReply.PATCH(req('PATCH', `quick-replies/${RID}`, { body: 'b' }), RPARAMS)],
    ['DELETE', () => quickReply.DELETE(req('DELETE', `quick-replies/${RID}`), RPARAMS)],
  ])('%s is 403 with read only and 401 signed out', async (_m, call) => {
    vi.mocked(authenticateAdmin).mockResolvedValue(admin(['whatsapp:read']) as any)
    expect((await call()).status).toBe(403)
    vi.mocked(authenticateAdmin).mockResolvedValue(null)
    expect((await call()).status).toBe(401)
  })

  it('POST normalises the shortcut and saves it as the admin', async () => {
    vi.mocked(queryOne).mockResolvedValue(row as any)
    const res = await quickReplies.POST(req('POST', 'quick-replies', { shortcut: 'Hello', body: 'Hi' }))
    expect(vi.mocked(queryOne).mock.calls[0][1]).toEqual(['hello', 'Hi', 'admin-1'])
    expect((await res.json()).reply.shortcut).toBe('hello')
  })

  it('POST 400 for a bad shortcut or empty body; 409 for a duplicate', async () => {
    expect((await quickReplies.POST(req('POST', 'quick-replies', { shortcut: 'no spaces', body: 'x' }))).status).toBe(400)
    expect((await quickReplies.POST(req('POST', 'quick-replies', { shortcut: 'ok', body: '' }))).status).toBe(400)
    vi.mocked(queryOne).mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }))
    const res = await quickReplies.POST(req('POST', 'quick-replies', { shortcut: 'ok', body: 'x' }))
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: 'That shortcut is taken' })
  })

  it('PATCH updates, 400 on empty, 404 on unknown or malformed id, 409 on duplicate', async () => {
    vi.mocked(queryOne).mockResolvedValue(row as any)
    expect((await quickReply.PATCH(req('PATCH', `quick-replies/${RID}`, { body: 'new' }), RPARAMS)).status).toBe(200)
    expect((await quickReply.PATCH(req('PATCH', `quick-replies/${RID}`, {}), RPARAMS)).status).toBe(400)
    expect((await quickReply.PATCH(req('PATCH', 'quick-replies/x', { body: 'b' }), { params: Promise.resolve({ id: 'x' }) })).status).toBe(404)
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await quickReply.PATCH(req('PATCH', `quick-replies/${RID}`, { body: 'b' }), RPARAMS)).status).toBe(404)
    vi.mocked(queryOne).mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }))
    expect((await quickReply.PATCH(req('PATCH', `quick-replies/${RID}`, { shortcut: 'dup' }), RPARAMS)).status).toBe(409)
  })

  it('DELETE removes it; 404 when it is gone or the id is malformed', async () => {
    vi.mocked(query).mockResolvedValue({ rowCount: 1 } as any)
    const res = await quickReply.DELETE(req('DELETE', `quick-replies/${RID}`), RPARAMS)
    expect(await res.json()).toEqual({ ok: true })
    vi.mocked(query).mockResolvedValue({ rowCount: 0 } as any)
    expect((await quickReply.DELETE(req('DELETE', `quick-replies/${RID}`), RPARAMS)).status).toBe(404)
    expect((await quickReply.DELETE(req('DELETE', 'quick-replies/x'), { params: Promise.resolve({ id: 'x' }) })).status).toBe(404)
  })
})
