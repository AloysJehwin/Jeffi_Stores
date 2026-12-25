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

import { decodeCursor, encodeCursor, listPeople } from '@controller/lib/owner-support/inbox'
import type { InboxView } from '@controller/lib/owner-support/inbox-types'
import { CONTACT, ME, me, MEMBER, O1, O2, OWNER, T1, TENANT, row } from './inbox-fixtures'

const COUNTED = 'count(*) FILTER'
const answer = (page: unknown[], counts: Record<string, unknown> = { mine: 2, unassigned: '3', open: 5, pending: 0 }) =>
  db.query.mockImplementation(async (sql: string) => ({ rows: sql.includes(COUNTED) ? [counts] : page }))
const pageCall = () => db.query.mock.calls.find(c => !String(c[0]).includes(COUNTED))!
const countCall = () => db.query.mock.calls.find(c => String(c[0]).includes(COUNTED))!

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
