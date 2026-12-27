import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>(), personTimeline: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const reply = vi.hoisted(() => ({ replyToPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/reply', () => reply)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { GET, POST } from '@controller/app/api/(admin)/admin/ecom/support/people/[id]/messages/route'

const ID = '11111111-1111-4111-8111-111111111111'
const OID = '22222222-2222-4222-8222-222222222222'
const TEAM = '33333333-3333-4333-8333-333333333333'
const BEFORE = '66666666-6666-4666-8666-666666666666'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const PERSON = { key: 'o:owner-1', id: ID, ownerConversationIds: [OID], teamConversationIds: [TEAM] }
const AFTER = { ...PERSON, status: 'pending' }
const PAGE = { messages: [{ id: 'm-1' }], hasMore: false, nextCursor: null }
const url = 'http://localhost/api/admin/ecom/support/people/x/messages'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const get = (qs = '', id = ID) => GET(new NextRequest(`${url}${qs}`), ctx(id))
const post = (body: unknown, id = ID) => POST(new NextRequest(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const ownerSent = { ok: true, message: { id: 'm-1', at: '2026-12-20T10:00:00.000Z', channel: 'email', number: null, owner: { id: 'm-1', status: 'sent', error: null } }, target: { kind: 'owner', id: OID } }

beforeEach(() => {
  vi.clearAllMocks()
  inbox.getPerson.mockReset()
  gate.supportGate.mockResolvedValue(admin)
  inbox.getPerson.mockResolvedValue(PERSON)
  inbox.personTimeline.mockResolvedValue(PAGE)
  reply.replyToPerson.mockResolvedValue(ownerSent)
})

describe('GET /support/people/[id]/messages', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(inbox.personTimeline).not.toHaveBeenCalled()
  })

  it('400s for a bad page query or an unknown channel', async () => {
    const bad = await get('?limit=0')
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'Invalid query' })
    expect((await get('?limit=20&before=nope')).status).toBe(400)
    const ch = await get('?channel=sms')
    expect(ch.status).toBe(400)
    expect(await ch.json()).toEqual({ error: 'Unknown channel' })
    expect(inbox.getPerson).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and an unknown person', async () => {
    expect((await get('', 'nope')).status).toBe(404)
    inbox.getPerson.mockResolvedValue(null)
    const res = await get()
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Conversation not found' })
    expect(inbox.personTimeline).not.toHaveBeenCalled()
  })

  it('the newest page of every channel by default', async () => {
    const res = await get()
    expect(await res.json()).toEqual(PAGE)
    expect(inbox.personTimeline).toHaveBeenCalledWith(PERSON, { before: null, limit: 50 }, null)
  })

  it('an older page of one channel', async () => {
    await get(`?limit=20&before=${BEFORE}&channel=email`)
    expect(inbox.personTimeline).toHaveBeenCalledWith(PERSON, { before: BEFORE, limit: 20 }, 'email')
  })
})

describe('POST /support/people/[id]/messages', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await post({ channel: 'email', body: 'Hi' })).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('reply')
    expect(reply.replyToPerson).not.toHaveBeenCalled()
  })

  it.each([
    [{}],
    [{ channel: 'sms', body: 'Hi' }],
    [{ channel: 'email', body: '   ' }],
    [{ channel: 'email', body: 'x'.repeat(4001) }],
    [{ channel: 'email', body: 'Hi', kind: 'call' }],
    [{ channel: 'email', body: 'Hi', aiDrafted: 'yes' }],
    ['not json'],
  ])('400s for a bad body %#', async body => {
    expect((await post(body)).status).toBe(400)
    expect(reply.replyToPerson).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and an unknown person', async () => {
    expect((await post({ channel: 'email', body: 'Hi' }, 'nope')).status).toBe(404)
    inbox.getPerson.mockResolvedValue(null)
    expect((await post({ channel: 'email', body: 'Hi' })).status).toBe(404)
    expect(reply.replyToPerson).not.toHaveBeenCalled()
  })

  it.each([
    ['no_email', 409, { error: 'Invalid body', code: 'no_email' }],
    ['no_owner', 409, { error: 'Invalid body', code: 'no_owner' }],
    ['no_consent', 409, { error: 'They have not agreed to WhatsApp messages yet. Wait until they write to you.', code: 'no_consent' }],
    ['opted_out', 409, { error: 'They opted out of WhatsApp messages.', code: 'opted_out' }],
    ['not_found', 404, { error: 'Conversation not found' }],
  ])('a refusal (%s) answers %i with its code, nothing audited', async (code, status, body) => {
    reply.replyToPerson.mockResolvedValue({ ok: false, code })
    const res = await post({ channel: 'whatsapp', body: 'Hi' })
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual(body)
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })

  it('a reply on the picked channel, as the caller, audited with its status', async () => {
    inbox.getPerson.mockResolvedValueOnce(PERSON).mockResolvedValueOnce(AFTER)
    const res = await post({ channel: 'email', body: '  Hello there  ', aiDrafted: true })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ message: ownerSent.message, person: AFTER })
    expect(reply.replyToPerson).toHaveBeenCalledWith({ person: PERSON, channel: 'email', kind: 'message', body: 'Hello there', aiDrafted: true, author: { id: 'c-1', name: 'Test Member' } })
    expect(audit.controllerAudit).toHaveBeenCalledTimes(1)
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1',
      action: 'send',
      entityType: 'owner_support_conversation',
      entityId: OID,
      summary: 'Support reply by email: sent',
    })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toEqual({ messageId: 'm-1', channel: 'email', status: 'sent', error: null, aiDrafted: true, source: 'support' })
  })

  it('a reply from the Team number is audited on the Team chat', async () => {
    reply.replyToPerson.mockResolvedValue({
      ok: true,
      message: { id: 'tm-1', at: '2026-12-20T10:00:00.000Z', channel: 'whatsapp', number: 'team', team: { id: 'tm-1', status: 'failed', error: 'send_failed' } },
      target: { kind: 'team', id: TEAM },
    })
    const res = await post({ channel: 'whatsapp', body: 'Hi' })
    expect(res.status).toBe(201)
    expect(reply.replyToPerson.mock.calls[0][0].aiDrafted).toBeUndefined()
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({ action: 'send', entityType: 'team_wa_conversation', entityId: TEAM, summary: 'Team WhatsApp message: failed' })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toEqual({ messageId: 'tm-1', status: 'failed', error: 'send_failed', source: 'support' })
  })

  it('a member confirming that a lead agreed is passed on and audited', async () => {
    const lead = { ...PERSON, team: { id: TEAM }, channels: [{ channel: 'whatsapp', number: 'team', reachable: false, refusal: 'no_consent' }] }
    inbox.getPerson.mockResolvedValue(lead)
    reply.replyToPerson.mockResolvedValue({ ok: true, message: { id: 'tm-1', channel: 'whatsapp', number: 'team', team: { id: 'tm-1', status: 'sent', error: null } }, target: { kind: 'team', id: TEAM } })
    expect((await post({ channel: 'whatsapp', body: 'Your site is ready', consent: true })).status).toBe(201)
    expect(reply.replyToPerson.mock.calls[0][0]).toMatchObject({ person: lead, consent: true })
    expect(audit.controllerAudit.mock.calls[0][0].metadata).toMatchObject({ consentRecorded: true })
  })

  it('a note is stored, not audited', async () => {
    reply.replyToPerson.mockResolvedValue({ ok: true, message: { id: 'n-1', channel: 'chat', number: null, owner: { id: 'n-1', status: 'internal', error: null } }, target: { kind: 'owner', id: OID } })
    const res = await post({ channel: 'chat', body: 'Called them', kind: 'note' })
    expect(res.status).toBe(201)
    expect(reply.replyToPerson.mock.calls[0][0]).toMatchObject({ channel: 'chat', kind: 'note', body: 'Called them' })
    expect(audit.controllerAudit).not.toHaveBeenCalled()
  })
})
