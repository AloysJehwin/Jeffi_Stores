import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ query: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: db.query }) }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ getTenantSender: vi.fn(), PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
const pane = vi.hoisted(() => ({ contactPane: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/contact-pane', () => pane)
const owner = vi.hoisted(() => ({
  getConversation: vi.fn<(...a: any[]) => any>(),
  getConversationRow: vi.fn<(...a: any[]) => any>(),
  messagesByIds: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/store', () => owner)
// The real blockOf / toConversation decide whether the Team number can take a reply.
const team = vi.hoisted(() => ({
  getConversationRow: vi.fn<(...a: any[]) => any>(),
  hasTeamNumber: vi.fn<(...a: any[]) => any>(),
  messagesByIds: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/team-whatsapp/store', async importOriginal => ({ ...(await importOriginal<typeof import('@controller/lib/team-whatsapp/store')>()), ...team }))

import { anchorsFor, getPerson, personTimeline, pickNumber } from '@controller/lib/owner-support/inbox'
import { CONTACT, CURSOR, LATER, MEMBER, O1, O2, OWNER, SOON, T1, TENANT, item, open, ownerConv, teamRow } from './inbox-fixtures'

function answerPerson(a: { items: unknown[]; inbound?: unknown[]; ownerInfo?: unknown[]; member?: unknown[] }) {
  db.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT i.* FROM items i')) return { rows: a.items }
    if (sql.includes("m.sender = 'owner'")) return { rows: a.inbound ?? [] }
    if (sql.includes('FROM controller_users WHERE id = $1')) return { rows: a.member ?? [] }
    if (sql.includes('FROM owners o')) return { rows: a.ownerInfo ?? [] }
    return { rows: [] }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  db.query.mockReset()
  db.query.mockResolvedValue({ rows: [] })
  owner.getConversation.mockResolvedValue(null)
  owner.getConversationRow.mockResolvedValue(null)
  owner.messagesByIds.mockResolvedValue([])
  team.getConversationRow.mockResolvedValue(null)
  team.hasTeamNumber.mockResolvedValue(true)
  team.messagesByIds.mockResolvedValue([])
  pane.contactPane.mockResolvedValue({ contactId: CONTACT })
})

describe('getPerson', () => {
  it('nothing for an id that is no conversation', async () => {
    expect(await getPerson(O1)).toBeNull()
    expect(db.query).toHaveBeenCalledTimes(1)
    expect(owner.getConversation).not.toHaveBeenCalled()
  })

  it('an owner and their Team chat as one person; WhatsApp leaves from the number they last wrote to', async () => {
    answerPerson({
      items: [
        item({ src: 'team', id: T1, unread: 2, status: 'open', assignee_role: 'support', ch_whatsapp: true, owner_id: OWNER, name: 'Test Owner', business: 'Lead Business', phone: '+15555550123' }),
        item({ src: 'owner', id: O1, unread: 1, status: 'pending', assignee_id: MEMBER, ch_chat: true, ch_whatsapp: true, owner_id: OWNER, tenant_id: TENANT, name: 'Test Owner', phone: '+15555550123', last_channel: 'chat' }),
        item({ src: 'owner', id: O2, status: 'resolved', ch_email: true, owner_id: OWNER, last_channel: 'email' }),
      ],
      inbound: [
        { channel: 'chat', number: 'ecom', at: '2026-12-19T09:00:00.000Z' },
        { channel: 'whatsapp', number: 'ecom', at: '2026-12-18T09:00:00.000Z' },
        { channel: 'whatsapp', number: 'team', at: '2026-12-20T09:00:00.000Z' },
      ],
      member: [{ name: 'Test Member', email: 'member@example.test' }],
    })
    owner.getConversation.mockResolvedValue(ownerConv({ waWindowOpen: true }))
    owner.getConversationRow.mockResolvedValue({ id: O1, contact_phone: '+15555550123', wa_window_expires_at: SOON })
    team.getConversationRow.mockResolvedValue(teamRow({ consent_whatsapp_at: '2026-12-01T00:00:00.000Z', wa_window_expires_at: LATER, assignee_role: 'support', unread: 2 }))
    const p = await getPerson(T1)
    expect(p).toMatchObject({
      key: 'o:' + OWNER,
      id: T1,
      name: 'Test Owner',
      store: 'Test Store',
      phone: '+15555550123',
      email: 'owner@example.test',
      ownerId: OWNER,
      tenantId: TENANT,
      status: 'open',
      automated: false,
      assigneeId: MEMBER,
      assigneeName: 'Test Member',
      assigneeRole: 'support',
      unread: 3,
      ownerConversationIds: [O1, O2],
      teamConversationIds: [T1],
      contact: { contactId: CONTACT },
      replyChannel: 'whatsapp',
    })
    expect(p!.conversations).toEqual([
      { id: T1, kind: 'team', status: 'open', unread: 2 },
      { id: O1, kind: 'owner', status: 'pending', unread: 1 },
      { id: O2, kind: 'owner', status: 'resolved', unread: 0 },
    ])
    expect(p!.channels).toEqual([
      open('chat'),
      { channel: 'whatsapp', reachable: true, refusal: null, number: 'team', windowOpen: true, windowExpiresAt: LATER, marketing: true },
      open('email'),
    ])
    expect(p!.team).toMatchObject({ id: T1, block: null })
    expect(db.query.mock.calls[0][1]).toEqual([T1])
    expect(db.query.mock.calls.find(c => String(c[0]).includes("m.sender = 'owner'"))![1]).toEqual([[O1, O2], [T1]])
    expect(owner.getConversation).toHaveBeenCalledWith(O1)
    expect(team.getConversationRow).toHaveBeenCalledWith(T1)
    expect(pane.contactPane).toHaveBeenCalledWith(CONTACT)
    // a known owner conversation: no separate owner lookup
    expect(db.query.mock.calls.some(c => String(c[0]).includes('FROM owners o'))).toBe(false)
  })

  it('in a scope: only those conversations, and no owner the inbox matched by number alone', async () => {
    answerPerson({ items: [item({ src: 'owner', id: O2, ch_whatsapp: true, owner_id: OWNER, name: 'Lead Person', phone: '+15555550199', last_channel: 'whatsapp' })] })
    owner.getConversation.mockResolvedValue(ownerConv({ id: O2 }))
    owner.getConversationRow.mockResolvedValue({ id: O2, contact_phone: '+15555550199', wa_window_expires_at: null })
    const p = await getPerson(O2, { ids: [O2], ownerId: null })
    expect(String(db.query.mock.calls[0][0])).toContain('i.id = ANY($1::uuid[])')
    expect(db.query.mock.calls[0][1]).toEqual([[O2]])
    expect(p).toMatchObject({ name: 'Lead Person', email: null, ownerId: null, ownerConversationIds: [O2] })
    expect(p!.channels.map(c => [c.channel, c.reachable])).toEqual([['whatsapp', true]])
    expect(db.query.mock.calls.some(c => String(c[0]).includes('FROM owners o'))).toBe(false)
  })

  it('"All" replies on the channel they last wrote on: here email; the ecom number for WhatsApp', async () => {
    answerPerson({
      items: [item({ src: 'owner', id: O1, ch_whatsapp: true, ch_email: true, owner_id: OWNER, phone: '+15555550123', last_channel: 'whatsapp' })],
      inbound: [
        { channel: 'whatsapp', number: 'ecom', at: '2026-12-18T09:00:00.000Z' },
        { channel: 'email', number: 'ecom', at: '2026-12-21T09:00:00.000Z' },
        { channel: 'whatsapp', number: 'team', at: null },
      ],
    })
    owner.getConversation.mockResolvedValue(ownerConv({ contactEmail: 'contact@example.test' }))
    owner.getConversationRow.mockResolvedValue({ id: O1, contact_phone: '+15555550123', wa_window_expires_at: null })
    const p = await getPerson(O1)
    expect(p!.replyChannel).toBe('email')
    expect(p!.email).toBe('contact@example.test')
    expect(p!.channels).toEqual([
      open('chat'),
      { channel: 'whatsapp', reachable: true, refusal: null, number: 'ecom', windowOpen: false, windowExpiresAt: null, marketing: false },
      open('email'),
    ])
    expect(p!.team).toBeNull()
    expect(team.getConversationRow).not.toHaveBeenCalled()
    expect(team.hasTeamNumber).not.toHaveBeenCalled()
  })

  it('their last channel blocked (a Team chat opted out): "All" falls back to email; an owner known by number is looked up', async () => {
    answerPerson({
      items: [item({ src: 'team', id: T1, ch_whatsapp: true, automated: true, owner_id: OWNER, name: 'Lead Person', business: 'Lead Business', phone: '+15555550123' })],
      inbound: [{ channel: 'whatsapp', number: 'team', at: '2026-12-20T09:00:00.000Z' }],
      ownerInfo: [{ name: 'Test Owner', email: 'owner@example.test', tenant_id: TENANT, tenant_name: 'Test Store' }],
    })
    team.getConversationRow.mockResolvedValue(teamRow({ opted_out_at: '2026-12-20T09:30:00.000Z' }))
    const p = await getPerson(T1)
    expect(p).toMatchObject({ name: 'Test Owner', store: 'Test Store', tenantId: TENANT, email: 'owner@example.test', automated: true, replyChannel: 'email', owner: null })
    expect(p!.channels).toEqual([
      open('chat'),
      { channel: 'whatsapp', reachable: false, refusal: 'opted_out', number: 'team', windowOpen: false, windowExpiresAt: null, marketing: false },
      open('email'),
    ])
    expect(db.query.mock.calls.find(c => String(c[0]).includes('FROM owners o'))![1]).toEqual([OWNER])
  })

  it.each([
    ['no_number', false, teamRow({ consent_whatsapp_at: '2026-12-01T00:00:00.000Z' }), 'ecom'],
    ['no_consent', true, teamRow({ last_inbound_at: null }), 'ecom'],
    ['opted_out', true, teamRow({ opted_out_at: '2026-12-20T09:30:00.000Z' }), 'team'],
  ])('a Team chat blocked by %s: an owner with an ecom number is written from %s', async (block, bound, chat, number) => {
    answerPerson({
      items: [
        item({ src: 'team', id: T1, ch_whatsapp: true, owner_id: OWNER, phone: '+15555550123' }),
        item({ src: 'owner', id: O1, ch_whatsapp: true, owner_id: OWNER, phone: '+15555550123' }),
      ],
      inbound: [
        { channel: 'whatsapp', number: 'ecom', at: '2026-12-18T09:00:00.000Z' },
        { channel: 'whatsapp', number: 'team', at: '2026-12-20T09:00:00.000Z' },
      ],
    })
    owner.getConversation.mockResolvedValue(ownerConv())
    owner.getConversationRow.mockResolvedValue({ id: O1, contact_phone: '+15555550123', wa_window_expires_at: null })
    team.hasTeamNumber.mockResolvedValue(bound)
    team.getConversationRow.mockResolvedValue(chat)
    const p = await getPerson(O1)
    expect(p!.team!.block).toBe(block)
    const wa = p!.channels.find(c => c.channel === 'whatsapp')!
    expect(wa.number).toBe(number)
    expect(wa.reachable).toBe(number === 'ecom')
  })

  it('consent a member recorded makes a lead reachable on the Team number; without it nothing can go out', async () => {
    const lead = { items: [item({ src: 'team', id: T1, person_key: 'p:5555550123', ch_whatsapp: true, name: 'Lead Person', phone: '+15555550123' })], inbound: [{ channel: 'whatsapp', number: 'team', at: null }] }
    answerPerson(lead)
    team.getConversationRow.mockResolvedValue(teamRow({ last_inbound_at: null, consent_at: '2026-12-20T09:00:00.000Z' }))
    const p = await getPerson(T1)
    expect(p!.channels).toEqual([{ channel: 'whatsapp', reachable: true, refusal: null, number: 'team', windowOpen: false, windowExpiresAt: null, marketing: false }])
    expect(p!.replyChannel).toBe('whatsapp')
    expect(p).toMatchObject({ ownerId: null, name: 'Lead Person', email: null })

    team.getConversationRow.mockResolvedValue(teamRow({ last_inbound_at: null }))
    const q = await getPerson(T1)
    expect(q!.channels).toEqual([{ channel: 'whatsapp', reachable: false, refusal: 'no_consent', number: 'team', windowOpen: false, windowExpiresAt: null, marketing: false }])
    expect(q!.replyChannel).toBeNull()
  })
})

describe('pickNumber', () => {
  it('the number they last wrote to; a tie goes to ecom', () => {
    expect(pickNumber(true, true, '2026-12-20T10:00:00.000Z', '2026-12-19T10:00:00.000Z', false)).toBe('ecom')
    expect(pickNumber(true, true, '2026-12-19T10:00:00.000Z', '2026-12-20T10:00:00.000Z', true)).toBe('team')
    expect(pickNumber(true, true, '2026-12-20T10:00:00.000Z', '2026-12-20T10:00:00.000Z', false)).toBe('ecom')
  })

  it('with one time, that number; with none, owners get ecom and leads team', () => {
    expect(pickNumber(true, true, null, '2026-12-20T10:00:00.000Z', true)).toBe('team')
    expect(pickNumber(true, true, '2026-12-20T10:00:00.000Z', null, false)).toBe('ecom')
    expect(pickNumber(true, true, null, null, true)).toBe('ecom')
    expect(pickNumber(true, true, null, null, false)).toBe('team')
  })

  it('one number, that one; neither, none', () => {
    expect(pickNumber(true, false, null, '2026-12-20T10:00:00.000Z', false)).toBe('ecom')
    expect(pickNumber(false, true, '2026-12-20T10:00:00.000Z', null, true)).toBe('team')
    expect(pickNumber(false, false, null, null, true)).toBeNull()
  })
})

describe('personTimeline', () => {
  const p = { ownerConversationIds: [O1], teamConversationIds: [T1] }
  const om = (id: string, channel: string) => ({ id, channel, body: 'From the owner thread', createdAt: '2026-12-20T10:00:00.000Z' })
  const tm = (id: string) => ({ id, body: 'From the Team chat', createdAt: '2026-12-20T11:00:00.000Z' })

  it('both tables, newest first in the query and oldest first back, one row more for hasMore', async () => {
    db.query.mockResolvedValue({ rows: [{ src: 'team', id: 'tm-2' }, { src: 'owner', id: 'om-1' }, { src: 'team', id: 'tm-1' }] })
    owner.messagesByIds.mockResolvedValue([om('om-1', 'whatsapp')])
    team.messagesByIds.mockResolvedValue([tm('tm-1'), tm('tm-2')])
    const page = await personTimeline(p, { before: null, limit: 2 })
    const [sql, args] = db.query.mock.calls[0]
    expect(args).toEqual([[O1], [T1], 3])
    expect(sql).toContain('FROM owner_support_messages m WHERE m.conversation_id = ANY($1::uuid[])')
    expect(sql).toContain('FROM team_wa_messages m WHERE m.conversation_id = ANY($2::uuid[])')
    expect(sql).toContain('ORDER BY x.created_at DESC, x.id DESC LIMIT $3')
    expect(owner.messagesByIds).toHaveBeenCalledWith(['om-1'])
    expect(team.messagesByIds).toHaveBeenCalledWith(['tm-2', 'tm-1'])
    expect(page).toEqual({
      messages: [
        { id: 'om-1', at: '2026-12-20T10:00:00.000Z', channel: 'whatsapp', number: 'ecom', owner: om('om-1', 'whatsapp') },
        { id: 'tm-2', at: '2026-12-20T11:00:00.000Z', channel: 'whatsapp', number: 'team', team: tm('tm-2') },
      ],
      hasMore: true,
      nextCursor: 'om-1',
    })
  })

  it('one channel keeps that channel of the owner thread; WhatsApp also takes the Team chat', async () => {
    db.query.mockResolvedValue({ rows: [{ src: 'owner', id: 'om-2' }] })
    owner.messagesByIds.mockResolvedValue([om('om-2', 'email')])
    const page = await personTimeline(p, { before: null, limit: 50 }, 'email')
    const [sql, args] = db.query.mock.calls[0]
    expect(args).toEqual([[O1], 'email', 51])
    expect(sql).toContain(' AND m.channel = $2')
    expect(sql).not.toContain('team_wa_messages')
    expect(page).toEqual({ messages: [{ id: 'om-2', at: '2026-12-20T10:00:00.000Z', channel: 'email', number: null, owner: om('om-2', 'email') }], hasMore: false, nextCursor: null })
    db.query.mockClear()
    await personTimeline(p, { before: null, limit: 50 }, 'whatsapp')
    const [wsql, wargs] = db.query.mock.calls[0]
    expect(wargs).toEqual([[O1], 'whatsapp', [T1], 51])
    expect(wsql).toContain('FROM team_wa_messages m WHERE m.conversation_id = ANY($3::uuid[])')
  })

  it('an older page: before the cursor message, found in either table', async () => {
    await personTimeline(p, { before: CURSOR, limit: 20 })
    const [sql, args] = db.query.mock.calls[0]
    expect(args).toEqual([[O1], [T1], CURSOR, 21])
    expect(sql).toContain('(x.created_at, x.id) < (SELECT k.created_at, k.id FROM (')
    expect(sql).toContain('SELECT created_at, id FROM owner_support_messages WHERE id = $3::uuid AND conversation_id = ANY($1::uuid[])')
    expect(sql).toContain('UNION ALL SELECT created_at, id FROM team_wa_messages WHERE id = $3::uuid AND conversation_id = ANY($2::uuid[])')
  })

  it('one channel with a cursor still binds the Team chat for the cursor', async () => {
    const page = await personTimeline(p, { before: CURSOR, limit: 20 }, 'email')
    const [sql, args] = db.query.mock.calls[0]
    expect(args).toEqual([[O1], 'email', CURSOR, [T1], 21])
    expect(sql).toContain('FROM team_wa_messages WHERE id = $3::uuid AND conversation_id = ANY($4::uuid[])')
    expect(page).toEqual({ messages: [], hasMore: false, nextCursor: null })
  })
})

describe('anchorsFor', () => {
  it('no keys, no query; else the latest conversation of each key that has one', async () => {
    expect(await anchorsFor([])).toEqual(new Map())
    expect(db.query).not.toHaveBeenCalled()
    db.query.mockResolvedValue({ rows: [{ person_key: 'o:' + OWNER, id: O1 }] })
    const m = await anchorsFor(['o:' + OWNER, 'p:5555550188'])
    expect(m.get('o:' + OWNER)).toBe(O1)
    expect(m.has('p:5555550188')).toBe(false)
    const [sql, args] = db.query.mock.calls[0]
    expect(args).toEqual([['o:' + OWNER, 'p:5555550188']])
    expect(sql).toContain('WHERE i.person_key = ANY($1::text[]) GROUP BY i.person_key')
  })
})
