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

import { anchorsFor, decodeCursor, encodeCursor, getPerson, listPeople, personTimeline, pickNumber } from '@controller/lib/owner-support/inbox'
import type { InboxView } from '@controller/lib/owner-support/inbox-types'

const ME = '44444444-4444-4444-8444-444444444444'
const me = { id: ME, role: 'support' }
const OWNER = '77777777-7777-4777-8777-777777777777'
const TENANT = '55555555-5555-4555-8555-555555555555'
const MEMBER = '99999999-9999-4999-8999-999999999999'
const CONTACT = '88888888-8888-4888-8888-888888888888'
const O1 = '11111111-1111-4111-8111-111111111111'
const O2 = '12222222-2222-4222-8222-222222222222'
const T1 = '21111111-1111-4111-8111-111111111111'
const CURSOR = '66666666-6666-4666-8666-666666666666'
const SOON = new Date(Date.now() + 3_600_000).toISOString()
const LATER = new Date(Date.now() + 7_200_000).toISOString()

const COUNTED = 'count(*) FILTER'
const answer = (page: unknown[], counts: Record<string, unknown> = { mine: 2, unassigned: '3', open: 5, pending: 0 }) =>
  db.query.mockImplementation(async (sql: string) => ({ rows: sql.includes(COUNTED) ? [counts] : page }))
const pageCall = () => db.query.mock.calls.find(c => !String(c[0]).includes(COUNTED))!
const countCall = () => db.query.mock.calls.find(c => String(c[0]).includes(COUNTED))!

// A people row as the page query returns it.
const row = (over: Record<string, unknown> = {}) => ({
  person_key: 'o:' + OWNER,
  anchor_id: O1,
  sort_at: '2026-12-20T10:00:00.000Z',
  sort_key: '2026-12-20T10:00:00.000000Z',
  unread: 0,
  status: 'open',
  automated: false,
  taken_over: false,
  ch_chat: false,
  ch_whatsapp: true,
  ch_email: false,
  owner_id: null,
  tenant_id: null,
  name: null,
  business: null,
  phone: null,
  email: null,
  owner_name: null,
  owner_email: null,
  tenant_name: null,
  assignee_id: null,
  assignee_name: null,
  assignee_email: null,
  assignee_role: null,
  last_src: 'owner',
  last_channel: 'whatsapp',
  preview: null,
  preview_sender: null,
  preview_kind: null,
  preview_author: null,
  ...over,
})

// One conversation of a person (the items CTE), either kind.
const item = (over: Record<string, unknown>) => ({
  src: 'owner',
  id: O1,
  person_key: 'o:' + OWNER,
  sort_at: '2026-12-20T10:00:00.000Z',
  unread: 0,
  status: 'open',
  assignee_id: null,
  assignee_role: null,
  automated: false,
  taken_over: false,
  ch_chat: false,
  ch_whatsapp: false,
  ch_email: false,
  owner_id: null,
  tenant_id: null,
  name: null,
  business: null,
  phone: null,
  email: null,
  last_channel: 'whatsapp',
  ...over,
})

// A Team WhatsApp chat row (team store CONV_SELECT).
const teamRow = (over: Record<string, unknown> = {}) => ({
  id: T1,
  phone: '+15555550123',
  contact_id: CONTACT,
  contact_name: null,
  owner_name: 'Test Owner',
  business_name: 'Lead Business',
  status: 'open',
  assignee_role: null,
  assignee_id: null,
  unread: 0,
  contact_status: 'contacted',
  consent_whatsapp_at: null,
  opted_out_at: null,
  suppressed: false,
  last_inbound_at: '2026-12-20T09:00:00.000Z',
  consent_at: null,
  wa_window_expires_at: null,
  taken_over_at: null,
  last_message_at: '2026-12-20T09:00:00.000Z',
  created_at: '2026-12-01T00:00:00.000Z',
  ...over,
})

const ownerConv = (over: Record<string, unknown> = {}) => ({
  id: O1,
  ownerId: OWNER,
  ownerName: 'Test Owner',
  ownerEmail: 'owner@example.test',
  contactEmail: null,
  tenantId: TENANT,
  tenantName: 'Test Store',
  waWindowOpen: false,
  ...over,
})

function answerPerson(a: { items: unknown[]; inbound?: unknown[]; ownerInfo?: unknown[]; member?: unknown[] }) {
  db.query.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT i.* FROM items i')) return { rows: a.items }
    if (sql.includes("m.sender = 'owner'")) return { rows: a.inbound ?? [] }
    if (sql.includes('FROM controller_users WHERE id = $1')) return { rows: a.member ?? [] }
    if (sql.includes('FROM owners o')) return { rows: a.ownerInfo ?? [] }
    return { rows: [] }
  })
}

const closed = (channel: string, refusal: string) => ({ channel, reachable: false, refusal, number: null, windowOpen: false, windowExpiresAt: null, marketing: false })
const open = (channel: string) => ({ ...closed(channel, ''), reachable: true, refusal: null })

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

describe('the list cursor', () => {
  it('round-trips unread, the time with its microseconds and the person key', () => {
    expect(decodeCursor(encodeCursor(true, '2026-12-20T10:00:00.123456Z', 'p:5555550123'))).toEqual({ unread: true, at: '2026-12-20T10:00:00.123456Z', key: 'p:5555550123' })
    expect(decodeCursor(encodeCursor(false, '2026-12-20T10:00:00.000000Z', 'e:a|b@example.test'))).toEqual({ unread: false, at: '2026-12-20T10:00:00.000000Z', key: 'e:a|b@example.test' })
  })

  it('refuses anything else', () => {
    const raw = (s: string) => Buffer.from(s).toString('base64url')
    expect(decodeCursor(null)).toBeNull()
    expect(decodeCursor(undefined)).toBeNull()
    expect(decodeCursor('')).toBeNull()
    expect(decodeCursor(raw('no pipes here'))).toBeNull()
    expect(decodeCursor(raw('1|2026-12-20T10:00:00Z'))).toBeNull()
    expect(decodeCursor(raw('2|2026-12-20T10:00:00Z|o:x'))).toBeNull()
    expect(decodeCursor(raw('1|not a date|o:x'))).toBeNull()
    expect(decodeCursor(raw('1|2026-12-20T10:00:00Z|'))).toBeNull()
    expect(decodeCursor(raw(`1|2026-12-20T10:00:00Z|${'k'.repeat(301)}`))).toBeNull()
  })
})

describe('listPeople', () => {
  it('the open view: a page query and a count query, the caller bound for "Mine"', async () => {
    answer([])
    const r = await listPeople({ view: 'open', me })
    expect(db.query).toHaveBeenCalledTimes(2)
    const [sql, args] = pageCall()
    expect(args).toEqual([ME, 'support', 31])
    expect(sql).toContain("WHERE p.hit AND TRUE AND p.status = 'open' AND NOT p.automated\n")
    expect(sql).toContain('ORDER BY (p.unread > 0) DESC, p.sort_at DESC, p.person_key DESC')
    expect(sql).toContain('LIMIT $3')
    expect(sql).toContain('i.assignee_id = $1::uuid OR (i.assignee_id IS NULL AND i.assignee_role = $2)')
    const [csql, cargs] = countCall()
    expect(cargs).toEqual([ME, 'support'])
    expect(csql).toContain('FROM people p WHERE p.hit AND TRUE')
    expect(csql).toContain(`count(*) FILTER (WHERE p.status = 'open' AND NOT p.assigned AND NOT p.automated)::int AS "unassigned"`)
    expect(r).toEqual({ people: [], counts: { mine: 2, unassigned: 3, open: 5, pending: 0, automated: 0 }, nextCursor: null })
  })

  it('joins both sources into one person: an owner (theirs, by KYC or store number, by sign-in email), else ten digits, else the email', async () => {
    answer([])
    await listPeople({ view: 'all', me })
    const [sql] = pageCall()
    expect(sql).toContain("'o:' || COALESCE(c.owner_id, po.owner_id, eo.id)::text")
    expect(sql).toContain("'p:' || right(regexp_replace(COALESCE(c.contact_phone, ''), '\\D', '', 'g'), 10)")
    expect(sql).toContain("'e:' || lower(c.contact_email)")
    expect(sql).toContain("CASE WHEN po.owner_id IS NOT NULL THEN 'o:' || po.owner_id::text ELSE 'p:' || right(regexp_replace(COALESCE(c.phone, ''), '\\D', '', 'g'), 10) END")
    expect(sql).toContain("right(regexp_replace(COALESCE(k.mobile, ''), '\\D', '', 'g'), 10) AS d")
    expect(sql).toContain("COALESCE(k.store_profile->>'whatsapp', '')")
    expect(sql).toContain('lower(e.email) = lower(c.contact_email)')
    expect(sql).toContain('FROM items i GROUP BY i.person_key')
  })

  it('a search binds the text (escaped) and, from three digits, the digits; the counts search the same', async () => {
    answer([])
    await listPeople({ view: 'open', me, q: ' Test 555 ' })
    const [sql, args] = pageCall()
    expect(args).toEqual(['%Test 555%', '%555%', ME, 'support', 31])
    expect(sql).toContain('o.name ILIKE $1')
    expect(sql).toContain('c.phone LIKE $2')
    expect(countCall()[1]).toEqual(['%Test 555%', '%555%', ME, 'support'])
    db.query.mockClear()
    await listPeople({ view: 'open', me, q: '50%_off' })
    expect(pageCall()[1]).toEqual(['%50\\%\\_off%', ME, 'support', 31])
    db.query.mockClear()
    await listPeople({ view: 'open', me, q: '   ' })
    expect(pageCall()[1]).toEqual([ME, 'support', 31])
  })

  it('a channel narrows the page and the counts', async () => {
    answer([])
    await listPeople({ view: 'pending', me, channel: 'email' })
    expect(pageCall()[0]).toContain("WHERE p.hit AND p.ch_email AND p.status = 'pending'\n")
    expect(countCall()[0]).toContain('FROM people p WHERE p.hit AND p.ch_email')
  })

  it.each([
    ['mine', 'p.mine'],
    ['unassigned', "p.status = 'open' AND NOT p.assigned AND NOT p.automated"],
    ['open', "p.status = 'open' AND NOT p.automated"],
    ['pending', "p.status = 'pending'"],
    ['automated', 'p.automated'],
    ['resolved', "p.status = 'resolved'"],
    ['all', 'TRUE'],
  ])('the %s view filters the page', async (view, where) => {
    answer([])
    await listPeople({ view: view as InboxView, me })
    expect(pageCall()[0]).toContain(`WHERE p.hit AND TRUE AND ${where}\n`)
  })

  it('one row more than the page means another page; the cursor is the last row shown', async () => {
    answer([
      row({ person_key: 'o:a', unread: 2, sort_key: '2026-12-20T10:00:00.000001Z' }),
      row({ person_key: 'p:5555550123', unread: 0, sort_key: '2026-12-19T10:00:00.000002Z' }),
      row({ person_key: 'e:x@example.test' }),
    ])
    const r = await listPeople({ view: 'all', me, limit: 2 })
    expect(pageCall()[1]).toEqual([ME, 'support', 3])
    expect(r.people.map(p => p.key)).toEqual(['o:a', 'p:5555550123'])
    expect(decodeCursor(r.nextCursor)).toEqual({ unread: false, at: '2026-12-19T10:00:00.000002Z', key: 'p:5555550123' })
  })

  it('a page that is not full has no cursor', async () => {
    answer([row({ unread: 1 }), row({ person_key: 'p:5555550123' })])
    expect((await listPeople({ view: 'all', me, limit: 2 })).nextCursor).toBeNull()
  })

  it('the cursor continues after its row: unread first, then newest, then the key; the counts ignore it', async () => {
    answer([])
    await listPeople({ view: 'open', me, limit: 2, cursor: encodeCursor(true, '2026-12-20T10:00:00.123456Z', 'p:5555550123') })
    const [sql, args] = pageCall()
    expect(sql).toContain('((p.unread > 0)::int, p.sort_at, p.person_key) < ($3::int, $4::timestamptz, $5::text)')
    expect(args).toEqual([ME, 'support', 1, '2026-12-20T10:00:00.123456Z', 'p:5555550123', 3])
    expect(countCall()[1]).toEqual([ME, 'support'])
  })

  it('a bad cursor is ignored; the page size stays within 1 and 100', async () => {
    answer([])
    await listPeople({ view: 'open', me, cursor: 'garbage', limit: 500 })
    expect(pageCall()[0]).not.toContain('p.person_key) <')
    expect(pageCall()[1]).toEqual([ME, 'support', 101])
    db.query.mockClear()
    await listPeople({ view: 'open', me, limit: 0 })
    expect(pageCall()[1]).toEqual([ME, 'support', 2])
  })

  it('maps rows to people: owner names first, the store, channels, unread and the preview', async () => {
    answer([
      row({
        anchor_id: O1,
        owner_name: 'Test Owner',
        name: 'Contact Name',
        phone: '+15555550123',
        owner_email: 'owner@example.test',
        email: 'contact@example.test',
        owner_id: OWNER,
        tenant_id: TENANT,
        tenant_name: 'Test Store',
        taken_over: true,
        assignee_id: MEMBER,
        assignee_email: 'member@example.test',
        assignee_role: 'support',
        unread: '3',
        ch_chat: true,
        ch_whatsapp: false,
        ch_email: true,
        last_channel: 'email',
        preview: 'x'.repeat(200),
        preview_sender: 'owner',
        preview_kind: 'message',
      }),
      row({ person_key: 'p:5555550188', anchor_id: T1, business: 'Lead Business', phone: '+15555550188', assignee_role: 'owner', unread: null, last_src: 'team', last_channel: null, preview: 'Hello' }),
      row({ person_key: 'e:lead@example.test', anchor_id: O2, email: 'lead@example.test', preview: 'Called them', preview_sender: 'admin', preview_kind: 'note', preview_author: MEMBER }),
    ])
    const { people } = await listPeople({ view: 'all', me })
    expect(people[0]).toEqual({
      key: 'o:' + OWNER,
      id: O1,
      name: 'Test Owner',
      store: 'Test Store',
      phone: '+15555550123',
      email: 'owner@example.test',
      ownerId: OWNER,
      tenantId: TENANT,
      status: 'open',
      automated: false,
      takenOver: true,
      assigneeId: MEMBER,
      assigneeName: 'member@example.test',
      assigneeRole: 'support',
      unread: 3,
      channels: ['chat', 'email'],
      lastAt: '2026-12-20T10:00:00.000Z',
      lastChannel: 'email',
      preview: { text: 'x'.repeat(160), from: 'them', authorId: null },
    })
    expect(people[1]).toMatchObject({
      name: 'Lead Business',
      store: 'Lead Business',
      email: null,
      assigneeRole: null,
      unread: 0,
      channels: ['whatsapp'],
      lastChannel: 'whatsapp',
      preview: { text: 'Hello', from: null, authorId: null },
    })
    expect(people[2]).toMatchObject({ name: 'lead@example.test', email: 'lead@example.test', preview: { text: 'Called them', from: 'note', authorId: MEMBER } })
  })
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
