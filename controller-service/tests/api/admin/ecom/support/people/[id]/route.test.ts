import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('server-only', () => ({}))
const gate = vi.hoisted(() => ({ supportGate: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/access', () => gate)
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const patcher = vi.hoisted(() => ({ updatePerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/person-patch', () => patcher)
const store = vi.hoisted(() => ({ markRead: vi.fn<(...a: any[]) => any>(), tenantExists: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/store', () => store)
const team = vi.hoisted(() => ({ getMember: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/store', () => team)
const audit = vi.hoisted(() => ({ controllerAudit: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/controller-auth/audit', () => audit)

import { GET, PATCH } from '@controller/app/api/(admin)/admin/ecom/support/people/[id]/route'

const ID = '11111111-1111-4111-8111-111111111111'
const OLD = '22222222-2222-4222-8222-222222222222'
const TEAM = '33333333-3333-4333-8333-333333333333'
const MEMBER = '44444444-4444-4444-8444-444444444444'
const TENANT = '55555555-5555-4555-8555-555555555555'
const admin = { controllerUserId: 'c-1', name: 'Test Member', email: 'member@example.test', role: 'support' }
const PERSON = {
  key: 'o:owner-1',
  id: ID,
  name: 'Test Owner',
  unread: 5,
  conversations: [
    { id: ID, kind: 'owner', status: 'open', unread: 2 },
    { id: OLD, kind: 'owner', status: 'resolved', unread: 0 },
    { id: TEAM, kind: 'team', status: 'open', unread: 3 },
  ],
  owner: { id: ID, unread: 2 },
  team: { id: TEAM, unread: 3 },
}
const AFTER = { ...PERSON, status: 'resolved' }
const url = 'http://localhost/api/admin/ecom/support/people/x'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const get = (id = ID) => GET(new NextRequest(url), ctx(id))
const patch = (body: unknown, id = ID) => PATCH(new NextRequest(url, { method: 'PATCH', body: typeof body === 'string' ? body : JSON.stringify(body) }), ctx(id))
const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 })

beforeEach(() => {
  vi.clearAllMocks()
  inbox.getPerson.mockReset()
  gate.supportGate.mockResolvedValue(admin)
  inbox.getPerson.mockResolvedValue(PERSON)
  patcher.updatePerson.mockResolvedValue([])
  store.tenantExists.mockResolvedValue(true)
  team.getMember.mockResolvedValue({ id: MEMBER, name: 'Test Member', role: 'support' })
})

describe('GET /support/people/[id]', () => {
  it('passes the gate refusal through (read)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await get()).status).toBe(401)
    expect(gate.supportGate.mock.calls[0][1]).toBe('read')
    expect(inbox.getPerson).not.toHaveBeenCalled()
  })

  it('404s for a bad uuid and an unknown person', async () => {
    const bad = await get('nope')
    expect(bad.status).toBe(404)
    expect(await bad.json()).toEqual({ error: 'Conversation not found' })
    expect(inbox.getPerson).not.toHaveBeenCalled()
    inbox.getPerson.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
    expect(inbox.getPerson).toHaveBeenCalledWith(ID)
  })

  it('marks their unread owner conversations read; Team chats keep their unread', async () => {
    const res = await get()
    expect(res.status).toBe(200)
    expect(store.markRead).toHaveBeenCalledTimes(1)
    expect(store.markRead).toHaveBeenCalledWith(ID)
    expect(await res.json()).toEqual({
      person: {
        ...PERSON,
        unread: 3,
        owner: { id: ID, unread: 0 },
        conversations: [
          { id: ID, kind: 'owner', status: 'open', unread: 0 },
          { id: OLD, kind: 'owner', status: 'resolved', unread: 0 },
          { id: TEAM, kind: 'team', status: 'open', unread: 3 },
        ],
      },
    })
  })

  it('a lead with no owner conversation: nothing to mark', async () => {
    inbox.getPerson.mockResolvedValue({ ...PERSON, owner: null, conversations: [{ id: TEAM, kind: 'team', status: 'open', unread: 1 }] })
    const body = await (await get()).json()
    expect(store.markRead).not.toHaveBeenCalled()
    expect(body.person).toMatchObject({ owner: null, unread: 1 })
  })
})

describe('PATCH /support/people/[id]', () => {
  it('passes the gate refusal through (reply)', async () => {
    gate.supportGate.mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await patch({ read: true })).status).toBe(401)
    expect(gate.supportGate.mock.calls.map(c => c[1])).toEqual(['reply'])
    expect(patcher.updatePerson).not.toHaveBeenCalled()
  })

  it.each([[{}], [{ status: 'closed' }], [{ assigneeId: 'x' }], [{ assigneeRole: 'owner' }], [{ tenantId: 'x' }], [{ read: false }], [{ takeover: 'yes' }], ['not json']])(
    '400s for a bad body %#',
    async body => {
      expect((await patch(body)).status).toBe(400)
      expect(patcher.updatePerson).not.toHaveBeenCalled()
    }
  )

  it.each([[{ status: 'resolved' }], [{ assigneeId: MEMBER }], [{ assigneeId: null }], [{ assigneeRole: 'support' }], [{ tenantId: TENANT }]])(
    'status, assignment and the store need manage; a refusal stops it %#',
    async body => {
      gate.supportGate.mockResolvedValueOnce(admin).mockResolvedValueOnce(forbidden())
      expect((await patch(body)).status).toBe(403)
      expect(gate.supportGate.mock.calls.map(c => c[1])).toEqual(['reply', 'manage'])
      expect(inbox.getPerson).not.toHaveBeenCalled()
      expect(patcher.updatePerson).not.toHaveBeenCalled()
    }
  )

  it.each([[{ read: true }], [{ takeover: true }], [{ takeover: false }]])('read and take over need only reply %#', async body => {
    expect((await patch(body)).status).toBe(200)
    expect(gate.supportGate.mock.calls.map(c => c[1])).toEqual(['reply'])
    expect(patcher.updatePerson).toHaveBeenCalledWith(PERSON, body, { id: 'c-1', name: 'Test Member' })
  })

  it('404s for a bad uuid and an unknown person', async () => {
    const bad = await patch({ read: true }, 'nope')
    expect(bad.status).toBe(404)
    expect(await bad.json()).toEqual({ error: 'Conversation not found' })
    inbox.getPerson.mockResolvedValue(null)
    expect((await patch({ status: 'resolved' })).status).toBe(404)
    expect(patcher.updatePerson).not.toHaveBeenCalled()
  })

  it('400s for an unknown member or store', async () => {
    team.getMember.mockResolvedValue(null)
    const m = await patch({ assigneeId: MEMBER })
    expect(m.status).toBe(400)
    expect(await m.json()).toEqual({ error: 'That team member was not found.' })
    expect(team.getMember).toHaveBeenCalledWith(MEMBER)
    store.tenantExists.mockResolvedValue(false)
    const s = await patch({ tenantId: TENANT })
    expect(s.status).toBe(400)
    expect(await s.json()).toEqual({ error: 'Store not found' })
    expect(store.tenantExists).toHaveBeenCalledWith(TENANT)
    expect(patcher.updatePerson).not.toHaveBeenCalled()
  })

  it('unassigning and unlinking look nothing up', async () => {
    expect((await patch({ assigneeId: null, tenantId: null })).status).toBe(200)
    expect(team.getMember).not.toHaveBeenCalled()
    expect(store.tenantExists).not.toHaveBeenCalled()
  })

  it('applies the patch to the person as the caller, audits each entry and answers the person again', async () => {
    inbox.getPerson.mockResolvedValueOnce(PERSON).mockResolvedValueOnce(AFTER)
    patcher.updatePerson.mockResolvedValue([
      { action: 'update', entityType: 'owner_support_conversation', entityId: ID, summary: 'Support conversation updated (status)', diff: { status: { from: 'open', to: 'resolved' } } },
      { action: 'update', entityType: 'team_wa_conversation', entityId: TEAM, summary: 'Team WhatsApp chat updated (status)', diff: { status: { from: 'open', to: 'resolved' } } },
    ])
    const res = await patch({ status: 'resolved', assigneeId: MEMBER, assigneeRole: 'support' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ person: AFTER })
    expect(patcher.updatePerson).toHaveBeenCalledWith(PERSON, { status: 'resolved', assigneeId: MEMBER, assigneeRole: 'support' }, { id: 'c-1', name: 'Test Member' })
    expect(inbox.getPerson).toHaveBeenCalledTimes(2)
    expect(audit.controllerAudit).toHaveBeenCalledTimes(2)
    expect(audit.controllerAudit.mock.calls[0][0]).toMatchObject({
      actorId: 'c-1',
      actorEmail: 'member@example.test',
      action: 'update',
      entityType: 'owner_support_conversation',
      entityId: ID,
      summary: 'Support conversation updated (status)',
      metadata: { diff: { status: { from: 'open', to: 'resolved' } }, source: 'support' },
    })
    expect(audit.controllerAudit.mock.calls[1][0]).toMatchObject({ entityType: 'team_wa_conversation', entityId: TEAM })
  })

  it('the author falls back to the email when the member has no name', async () => {
    gate.supportGate.mockResolvedValue({ ...admin, name: '' })
    await patch({ takeover: true })
    expect(patcher.updatePerson.mock.calls[0][2]).toEqual({ id: 'c-1', name: 'member@example.test' })
  })
})
