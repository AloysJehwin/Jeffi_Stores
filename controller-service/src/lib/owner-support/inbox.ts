import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { toHistoryPage, type HistoryPage, type HistoryQuery } from '@/lib/shared/chat-history'
import { isControllerRole } from '@/lib/controller-auth/roles'
import { contactPane } from '@controller/lib/team-whatsapp/contact-pane'
import {
  getConversationRow as getTeamRow,
  hasTeamNumber,
  messagesByIds as teamMessagesByIds,
  toConversation as toTeamConversation,
} from '@controller/lib/team-whatsapp/store'
import { getConversation, getConversationRow, messagesByIds as ownerMessagesByIds } from './store'
import {
  INBOX_CHANNELS,
  type ChannelState,
  type CountedView,
  type InboxCounts,
  type InboxListResponse,
  type InboxPerson,
  type InboxView,
  type PersonDetail,
  type PersonMessage,
  type WaNumber,
} from './inbox-types'
import type { SupportChannel, SupportStatus } from './types'

// One Support inbox read from both tables at once (owner_support_* and team_wa_*, both in the flagship DB). A person
// is an owner (their own id, or the owner whose KYC mobile or store WhatsApp/phone is the number, or whose sign-in email
// it is), else a phone (last ten digits), else an email. Every query here groups both sources by that key.

const pool = () => controlPlanePool()
type Row = Record<string, any>
type Bind = (v: unknown) => string

export const PAGE_SIZE = 30

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())
const binder = (args: unknown[]): Bind => v => (args.push(v), `$${args.length}`)
const like = (q: string) => `%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`
/** The last ten digits of a phone column, as findOwnerByPhone compares numbers. */
const last10 = (col: string) => `right(regexp_replace(COALESCE(${col}, ''), '\\D', '', 'g'), 10)`

/** phone_owner: each number's owner (KYC mobile first, newest first); items: one row per conversation of either kind. */
function itemsCte(add: Bind, q: string | null): string {
  const t = q?.trim()
  let ownerHit = 'TRUE'
  let teamHit = 'TRUE'
  if (t) {
    const p = add(like(t))
    const digits = t.replace(/\D/g, '')
    const d = digits.length >= 3 ? add(`%${digits}%`) : null
    ownerHit = `(o.name ILIKE ${p} OR o.email ILIKE ${p} OR c.contact_name ILIKE ${p} OR c.contact_phone ILIKE ${p} OR c.contact_email ILIKE ${p}
        OR t.display_name ILIKE ${p} OR t.slug ILIKE ${p} OR c.subject ILIKE ${p}${d ? ` OR regexp_replace(COALESCE(c.contact_phone, ''), '\\D', '', 'g') LIKE ${d}` : ''}
        OR EXISTS (SELECT 1 FROM owner_support_messages s WHERE s.conversation_id = c.id AND s.body ILIKE ${p}))`
    teamHit = `(c.contact_name ILIKE ${p} OR oc.business_name ILIKE ${p} OR oc.owner_name ILIKE ${p} OR po_o.name ILIKE ${p} OR po_o.email ILIKE ${p}${d ? ` OR c.phone LIKE ${d}` : ''})`
  }
  const ownerOf = `COALESCE(c.owner_id, po.owner_id, eo.id)`
  const said = (ch: SupportChannel) =>
    `(c.channel = '${ch}' OR EXISTS (SELECT 1 FROM owner_support_messages x WHERE x.conversation_id = c.id AND x.kind = 'message' AND x.channel = '${ch}'))`
  return `
  phone_owner AS (
    SELECT DISTINCT ON (d) d, owner_id FROM (
      SELECT ${last10('k.mobile')} AS d, k.owner_id, 0 AS r, k.updated_at FROM tenant_kyc k
      UNION ALL SELECT ${last10(`k.store_profile->>'whatsapp'`)}, k.owner_id, 1, k.updated_at FROM tenant_kyc k
      UNION ALL SELECT ${last10(`k.store_profile->>'phone'`)}, k.owner_id, 1, k.updated_at FROM tenant_kyc k
    ) n WHERE length(d) = 10 AND owner_id IS NOT NULL
    ORDER BY d, r, updated_at DESC
  ),
  items AS (
    SELECT 'owner'::text AS src, c.id,
           CASE WHEN ${ownerOf} IS NOT NULL THEN 'o:' || ${ownerOf}::text
                WHEN ${last10('c.contact_phone')} <> '' THEN 'p:' || ${last10('c.contact_phone')}
                WHEN COALESCE(c.contact_email, '') <> '' THEN 'e:' || lower(c.contact_email)
                ELSE 'c:' || c.id::text END AS person_key,
           COALESCE(c.last_message_at, c.created_at) AS sort_at, c.unread_count::int AS unread, c.status::text AS status,
           c.assignee_controller_user_id AS assignee_id, NULL::text AS assignee_role, false AS automated, false AS taken_over,
           ${said('chat')} AS ch_chat, ${said('whatsapp')} AS ch_whatsapp, ${said('email')} AS ch_email,
           ${ownerOf} AS owner_id, c.tenant_id, c.contact_name::text AS name, NULL::text AS business,
           c.contact_phone::text AS phone, c.contact_email::text AS email,
           lm.body AS preview, lm.sender::text AS preview_sender, lm.kind::text AS preview_kind,
           lm.author_controller_user_id AS preview_author, COALESCE(lm.channel, c.channel)::text AS last_channel,
           ${ownerHit} AS hit
      FROM owner_support_conversations c
      LEFT JOIN owners o ON o.id = c.owner_id
      LEFT JOIN tenants t ON t.id = c.tenant_id
      LEFT JOIN phone_owner po ON c.owner_id IS NULL AND po.d = ${last10('c.contact_phone')}
      LEFT JOIN LATERAL (
        SELECT e.id FROM owners e
         WHERE c.owner_id IS NULL AND po.owner_id IS NULL AND c.contact_email IS NOT NULL AND lower(e.email) = lower(c.contact_email)
         LIMIT 1
      ) eo ON true
      LEFT JOIN LATERAL (
        SELECT m.sender, m.kind, m.body, m.channel, m.author_controller_user_id FROM owner_support_messages m
         WHERE m.conversation_id = c.id ORDER BY m.created_at DESC, m.id DESC LIMIT 1
      ) lm ON true
    UNION ALL
    SELECT 'team'::text, c.id,
           CASE WHEN po.owner_id IS NOT NULL THEN 'o:' || po.owner_id::text ELSE 'p:' || ${last10('c.phone')} END,
           COALESCE(c.last_message_at, c.created_at), c.unread::int, c.status::text,
           c.assignee_id, c.assignee_role::text,
           (c.taken_over_at IS NULL AND EXISTS (SELECT 1 FROM team_wa_messages x WHERE x.conversation_id = c.id AND x.sender_kind IN ('workflow', 'ai'))),
           c.taken_over_at IS NOT NULL,
           false, true, false,
           po.owner_id, NULL::uuid, COALESCE(c.contact_name, oc.owner_name)::text, oc.business_name::text,
           c.phone::text, NULL::text,
           c.last_preview, NULL::text, NULL::text, NULL::uuid, 'whatsapp'::text,
           ${teamHit}
      FROM team_wa_conversations c
      LEFT JOIN outreach_contacts oc ON oc.id = c.contact_id
      LEFT JOIN phone_owner po ON po.d = ${last10('c.phone')}
      LEFT JOIN owners po_o ON po_o.id = po.owner_id
  )`
}

/**
 * people: one row per person. Status is the most urgent of their conversations; automated when every open one is a
 * chat a workflow runs; mine when an open one is assigned to me (or to my team with no member named).
 */
function peopleCte(me: string, role: string): string {
  const latest = (col: string) => `(array_agg(i.${col} ORDER BY i.sort_at DESC, i.id DESC))[1]`
  const latestSet = (col: string) => `(array_agg(i.${col} ORDER BY i.sort_at DESC, i.id DESC) FILTER (WHERE i.${col} IS NOT NULL))[1]`
  const active = `(i.status <> 'resolved')`
  return `
  people AS (
    SELECT i.person_key, max(i.sort_at) AS sort_at, sum(i.unread)::int AS unread,
           CASE WHEN bool_or(i.status = 'open') THEN 'open' WHEN bool_or(i.status = 'pending') THEN 'pending' ELSE 'resolved' END AS status,
           (bool_or(i.automated AND ${active}) AND bool_and(i.automated OR NOT ${active})) AS automated,
           bool_or(${active} AND (i.assignee_id IS NOT NULL OR i.assignee_role IS NOT NULL)) AS assigned,
           bool_or(${active} AND (i.assignee_id = ${me}::uuid OR (i.assignee_id IS NULL AND i.assignee_role = ${role}))) AS mine,
           bool_or(i.taken_over) AS taken_over,
           bool_or(i.ch_chat) AS ch_chat, bool_or(i.ch_whatsapp) AS ch_whatsapp, bool_or(i.ch_email) AS ch_email,
           bool_or(i.hit) AS hit,
           ${latest('id')} AS anchor_id, ${latest('src')} AS last_src, ${latest('preview')} AS preview,
           ${latest('preview_sender')} AS preview_sender, ${latest('preview_kind')} AS preview_kind,
           ${latest('preview_author')} AS preview_author, ${latest('last_channel')} AS last_channel,
           ${latestSet('owner_id')} AS owner_id, ${latestSet('tenant_id')} AS tenant_id, ${latestSet('name')} AS name,
           ${latestSet('business')} AS business, ${latestSet('phone')} AS phone, ${latestSet('email')} AS email,
           (array_agg(i.assignee_id ORDER BY ${active} DESC, i.sort_at DESC) FILTER (WHERE i.assignee_id IS NOT NULL))[1] AS assignee_id,
           (array_agg(i.assignee_role ORDER BY ${active} DESC, i.sort_at DESC) FILTER (WHERE i.assignee_role IS NOT NULL))[1] AS assignee_role
      FROM items i GROUP BY i.person_key
  )`
}

// unassigned and open leave out people a workflow still runs (they have their own view).
const VIEW_SQL: Record<InboxView, string> = {
  mine: `p.mine`,
  unassigned: `p.status = 'open' AND NOT p.assigned AND NOT p.automated`,
  open: `p.status = 'open' AND NOT p.automated`,
  pending: `p.status = 'pending'`,
  automated: `p.automated`,
  resolved: `p.status = 'resolved'`,
  all: `TRUE`,
}
const COUNTED: CountedView[] = ['mine', 'unassigned', 'open', 'pending', 'automated']

/** The cursor: unread first, newest first, then the person key; the time keeps Postgres' microseconds. */
export const encodeCursor = (unread: boolean, at: string, key: string) => Buffer.from(`${unread ? 1 : 0}|${at}|${key}`).toString('base64url')
export function decodeCursor(c: string | null | undefined): { unread: boolean; at: string; key: string } | null {
  if (!c) return null
  const s = Buffer.from(c, 'base64url').toString()
  const a = s.indexOf('|')
  const b = a < 0 ? -1 : s.indexOf('|', a + 1)
  if (b < 0) return null
  const [u, at, key] = [s.slice(0, a), s.slice(a + 1, b), s.slice(b + 1)]
  return (u === '0' || u === '1') && key && key.length <= 300 && !Number.isNaN(Date.parse(at)) ? { unread: u === '1', at, key } : null
}

const SORT_KEY = `to_char(p.sort_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

function previewFrom(r: Row): NonNullable<InboxPerson['preview']>['from'] {
  if (r.last_src === 'team') return null
  if (r.preview_sender === 'owner') return 'them'
  if (r.preview_sender === 'system') return 'system'
  return r.preview_kind === 'note' ? 'note' : 'team'
}

function toPerson(r: Row): InboxPerson {
  return {
    key: r.person_key,
    id: r.anchor_id,
    name: r.owner_name || r.name || r.business || r.phone || r.owner_email || r.email || null,
    store: r.tenant_name || r.business || null,
    phone: r.phone ?? null,
    email: r.owner_email || r.email || null,
    ownerId: r.owner_id ?? null,
    tenantId: r.tenant_id ?? null,
    status: r.status as SupportStatus,
    automated: !!r.automated,
    takenOver: !!r.taken_over,
    assigneeId: r.assignee_id ?? null,
    assigneeName: r.assignee_name || r.assignee_email || null,
    assigneeRole: isControllerRole(r.assignee_role) ? r.assignee_role : null,
    unread: Number(r.unread) || 0,
    channels: INBOX_CHANNELS.filter(ch => !!r[`ch_${ch}`]),
    lastAt: iso(r.sort_at)!,
    lastChannel: (r.last_channel ?? 'whatsapp') as SupportChannel,
    preview: r.preview == null ? null : { text: String(r.preview).slice(0, 160), from: previewFrom(r), authorId: r.preview_author ?? null },
  }
}

export interface PeopleInput {
  view: InboxView
  /** The caller: "Mine" is them, or their team with no member named. */
  me: { id: string; role: string }
  q?: string | null
  channel?: SupportChannel | null
  cursor?: string | null
  limit?: number
}

/** One page of people for a view, plus the counted views, under the same search and channel. */
export async function listPeople(i: PeopleInput): Promise<InboxListResponse> {
  const limit = Math.min(Math.max(i.limit ?? PAGE_SIZE, 1), 100)
  const chan = i.channel && (INBOX_CHANNELS as readonly string[]).includes(i.channel) ? `p.ch_${i.channel}` : 'TRUE'

  const args: unknown[] = []
  const add = binder(args)
  const items = itemsCte(add, i.q ?? null)
  const people = peopleCte(add(i.me.id), add(i.me.role))
  const where = ['p.hit', chan, VIEW_SQL[i.view]]
  const cur = decodeCursor(i.cursor)
  if (cur) where.push(`((p.unread > 0)::int, p.sort_at, p.person_key) < (${add(cur.unread ? 1 : 0)}::int, ${add(cur.at)}::timestamptz, ${add(cur.key)}::text)`)
  const page = pool().query(
    `WITH ${items}, ${people}
     SELECT p.*, ${SORT_KEY} AS sort_key, o.name AS owner_name, o.email AS owner_email, t.display_name AS tenant_name,
            u.name AS assignee_name, u.email AS assignee_email
       FROM people p
       LEFT JOIN owners o ON o.id = p.owner_id
       LEFT JOIN tenants t ON t.id = p.tenant_id
       LEFT JOIN controller_users u ON u.id = p.assignee_id
      WHERE ${where.join(' AND ')}
      ORDER BY (p.unread > 0) DESC, p.sort_at DESC, p.person_key DESC
      LIMIT ${add(limit + 1)}`,
    args
  )

  const cargs: unknown[] = []
  const cadd = binder(cargs)
  const citems = itemsCte(cadd, i.q ?? null)
  const cpeople = peopleCte(cadd(i.me.id), cadd(i.me.role))
  const counted = pool().query(
    `WITH ${citems}, ${cpeople}
     SELECT ${COUNTED.map(v => `count(*) FILTER (WHERE ${VIEW_SQL[v]})::int AS "${v}"`).join(', ')}
       FROM people p WHERE p.hit AND ${chan}`,
    cargs
  )
  const [rows, c] = await Promise.all([page.then(r => r.rows), counted.then(r => (r.rows[0] ?? {}) as Row)])
  const more = rows.length > limit
  const shown = rows.slice(0, limit)
  const last = shown[shown.length - 1]
  return {
    people: shown.map(toPerson),
    counts: Object.fromEntries(COUNTED.map(v => [v, Number(c[v] ?? 0)])) as InboxCounts,
    nextCursor: more && last ? encodeCursor(Number(last.unread) > 0, last.sort_key, last.person_key) : null,
  }
}

// ---- one person ----

/** Every conversation of the person `anchorId` belongs to (either kind), newest first. */
async function personItems(anchorId: string, ids?: string[]): Promise<Row[]> {
  const args: unknown[] = []
  const add = binder(args)
  const items = itemsCte(add, null)
  const where = ids ? `i.id = ANY(${add(ids)}::uuid[])` : `i.person_key = (SELECT x.person_key FROM items x WHERE x.id = ${add(anchorId)}::uuid LIMIT 1)`
  const r = await pool().query(
    `WITH ${items}
     SELECT i.* FROM items i
      WHERE ${where}
      ORDER BY i.sort_at DESC, i.id DESC`,
    args
  )
  return r.rows
}

/** The latest conversation of each person key that has one (New conversation opens it instead of starting another). */
export async function anchorsFor(keys: string[]): Promise<Map<string, string>> {
  if (!keys.length) return new Map()
  const args: unknown[] = []
  const add = binder(args)
  const items = itemsCte(add, null)
  const r = await pool().query(
    `WITH ${items}
     SELECT i.person_key, (array_agg(i.id ORDER BY i.sort_at DESC, i.id DESC))[1] AS id
       FROM items i WHERE i.person_key = ANY(${add(keys)}::text[]) GROUP BY i.person_key`,
    args
  )
  return new Map(r.rows.map((x: Row) => [String(x.person_key), String(x.id)]))
}

/** When they last wrote on each channel (and, on WhatsApp, to which number). */
async function lastInbound(ownerIds: string[], teamIds: string[]): Promise<{ channel: SupportChannel; number: WaNumber | null; at: string }[]> {
  const r = await pool().query(
    `SELECT m.channel::text AS channel, 'ecom'::text AS number, max(m.created_at) AS at FROM owner_support_messages m
      WHERE m.conversation_id = ANY($1::uuid[]) AND m.sender = 'owner' GROUP BY m.channel
     UNION ALL
     SELECT 'whatsapp', 'team', max(m.created_at) FROM team_wa_messages m WHERE m.conversation_id = ANY($2::uuid[]) AND m.direction = 'in'`,
    [ownerIds, teamIds]
  )
  return r.rows
    .filter((x: Row) => x.at)
    .map((x: Row) => ({ channel: x.channel as SupportChannel, number: x.channel === 'whatsapp' ? (x.number as WaNumber) : null, at: iso(x.at)! }))
}

/** An owner known only through a number or an email: their name, sign-in email and latest store. */
async function ownerInfo(ownerId: string): Promise<{ name: string | null; email: string | null; tenantId: string | null; tenantName: string | null } | null> {
  const r = await pool().query(
    `SELECT o.name, o.email, k.tenant_id, t.display_name AS tenant_name
       FROM owners o
       LEFT JOIN LATERAL (SELECT tenant_id FROM tenant_kyc WHERE owner_id = o.id ORDER BY updated_at DESC LIMIT 1) k ON true
       LEFT JOIN tenants t ON t.id = k.tenant_id
      WHERE o.id = $1`,
    [ownerId]
  )
  const x = r.rows[0]
  return x ? { name: x.name ?? null, email: x.email ?? null, tenantId: x.tenant_id ?? null, tenantName: x.tenant_name ?? null } : null
}

async function memberName(id: string | null): Promise<string | null> {
  if (!id) return null
  const r = await pool().query(`SELECT name, email FROM controller_users WHERE id = $1`, [id])
  return r.rows[0] ? r.rows[0].name || r.rows[0].email || null : null
}

/** The WhatsApp number a reply leaves from: the one they last wrote to; with neither, owners get the ecom number. */
export function pickNumber(ecom: boolean, team: boolean, ecomAt: string | null, teamAt: string | null, isOwner: boolean): WaNumber | null {
  if (ecom && team) {
    if (ecomAt && teamAt) return ecomAt >= teamAt ? 'ecom' : 'team'
    if (ecomAt || teamAt) return ecomAt ? 'ecom' : 'team'
    return isOwner ? 'ecom' : 'team'
  }
  return ecom ? 'ecom' : team ? 'team' : null
}

const closed = (channel: SupportChannel, refusal: ChannelState['refusal']): ChannelState => ({
  channel,
  reachable: false,
  refusal,
  number: null,
  windowOpen: false,
  windowExpiresAt: null,
  marketing: false,
})
const open = (channel: SupportChannel): ChannelState => ({ ...closed(channel, null), reachable: true })

/** Only these conversations, and the owner the caller vouches for instead of the inbox's match (the fix notice). */
export interface PersonScope {
  ids: string[]
  ownerId: string | null
}

/** The person `anchorId` (any conversation id of either kind) with everything the thread, composer and panes need. */
export async function getPerson(anchorId: string, scope?: PersonScope): Promise<PersonDetail | null> {
  const items = await personItems(anchorId, scope?.ids)
  if (!items.length) return null
  const ownerIds = items.filter(i => i.src === 'owner').map(i => String(i.id))
  const teamIds = items.filter(i => i.src === 'team').map(i => String(i.id))
  const [owner, ownerRow, teamRow, hasNumber, inbound] = await Promise.all([
    ownerIds[0] ? getConversation(ownerIds[0]) : Promise.resolve(null),
    ownerIds[0] ? getConversationRow(ownerIds[0]) : Promise.resolve(null),
    teamIds[0] ? getTeamRow(teamIds[0]) : Promise.resolve(null),
    teamIds[0] ? hasTeamNumber() : Promise.resolve(false),
    lastInbound(ownerIds, teamIds),
  ])
  const team = teamRow ? toTeamConversation(teamRow, hasNumber) : null
  const ownerId: string | null = scope ? scope.ownerId : (items.find(i => i.owner_id)?.owner_id ?? null)
  // In a scope, the conversation's own owner counts only when it is the one vouched for.
  const own = !scope || owner?.ownerId === ownerId
  const known = ownerId && !(own && owner?.ownerId) ? await ownerInfo(ownerId) : null
  const first = (col: string): string | null => items.find(i => i[col])?.[col] ?? null

  // Channels: Website needs an owner (the Help chat is theirs), email an address, WhatsApp a number we can send from.
  const email = owner?.contactEmail || (own ? owner?.ownerEmail : null) || known?.email || null
  const ecomPhone = !!ownerRow?.contact_phone
  const at = (n: WaNumber) => inbound.find(x => x.channel === 'whatsapp' && x.number === n)?.at ?? null
  let number = pickNumber(ecomPhone, !!team, at('ecom'), at('team'), !!ownerId)
  // A Team number that isn't bound, or a lead's missing consent, doesn't stop an owner's ecom number; an opt-out does.
  if (number === 'team' && ecomPhone && (team?.block === 'no_number' || team?.block === 'no_consent')) number = 'ecom'
  const wa: ChannelState =
    number === 'team' && team
      ? {
          channel: 'whatsapp',
          reachable: !team.block,
          refusal: team.block,
          number,
          windowOpen: team.waWindowOpen,
          windowExpiresAt: team.waWindowExpiresAt,
          marketing: !!teamRow?.consent_whatsapp_at,
        }
      : number === 'ecom'
        ? { ...open('whatsapp'), number, windowOpen: !!owner?.waWindowOpen, windowExpiresAt: iso(ownerRow?.wa_window_expires_at) }
        : closed('whatsapp', 'no_phone')
  const states: ChannelState[] = [ownerId ? open('chat') : closed('chat', 'no_owner'), wa, email ? open('email') : closed('email', 'no_email')]
  const channels = states.filter(s => s.reachable || items.some(i => i[`ch_${s.channel}`]))

  const lastIn = [...inbound].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))[0]
  const lastChannel = (lastIn?.channel ?? items[0].last_channel ?? 'whatsapp') as SupportChannel
  const reach = (ch: SupportChannel) => channels.some(s => s.channel === ch && s.reachable)
  const replyChannel = reach(lastChannel) ? lastChannel : ((['whatsapp', 'email', 'chat'] as const).find(reach) ?? null)

  const active = items.filter(i => i.status !== 'resolved')
  const byActive = [...items].sort((a, b) => Number(b.status !== 'resolved') - Number(a.status !== 'resolved'))
  const assigneeId: string | null = byActive.find(i => i.assignee_id)?.assignee_id ?? null
  const assigneeRole: string | null = byActive.find(i => i.assignee_role)?.assignee_role ?? null
  const status: SupportStatus = items.some(i => i.status === 'open') ? 'open' : items.some(i => i.status === 'pending') ? 'pending' : 'resolved'
  const [assigneeName, contact] = await Promise.all([memberName(assigneeId), team?.contactId ? contactPane(team.contactId) : Promise.resolve(null)])

  return {
    key: String(items[0].person_key),
    id: anchorId,
    name: (own ? owner?.ownerName : null) || known?.name || first('name') || first('business') || first('phone') || email,
    store: (own ? owner?.tenantName : null) || known?.tenantName || first('business'),
    phone: first('phone'),
    email,
    ownerId,
    tenantId: owner?.tenantId ?? known?.tenantId ?? null,
    status,
    automated: active.some(i => i.automated) && active.every(i => i.automated),
    assigneeId,
    assigneeName,
    assigneeRole: isControllerRole(assigneeRole) ? assigneeRole : null,
    unread: items.reduce((n, i) => n + (Number(i.unread) || 0), 0),
    conversations: items.map(i => ({ id: String(i.id), kind: i.src === 'team' ? ('team' as const) : ('owner' as const), status: i.status as SupportStatus, unread: Number(i.unread) || 0 })),
    owner,
    ownerConversationIds: ownerIds,
    team,
    teamConversationIds: teamIds,
    contact,
    channels,
    replyChannel,
  }
}

// ---- the timeline ----

/**
 * One page of the person's messages from both tables, newest first in the query and oldest first back (the shared
 * history contract). `channel` keeps one channel: WhatsApp is both numbers. The cursor is a message id of either table.
 */
export async function personTimeline(
  p: Pick<PersonDetail, 'ownerConversationIds' | 'teamConversationIds'>,
  q: HistoryQuery,
  channel: SupportChannel | null = null
): Promise<HistoryPage<PersonMessage>> {
  const args: unknown[] = []
  const add = binder(args)
  const oIds = add(p.ownerConversationIds)
  const withTeam = !channel || channel === 'whatsapp'
  let tIds: string | null = null
  const team = () => (tIds ??= add(p.teamConversationIds))
  const ownerChannel = channel ? ` AND m.channel = ${add(channel)}` : ''
  const sources = [`SELECT 'owner'::text AS src, m.id, m.created_at FROM owner_support_messages m WHERE m.conversation_id = ANY(${oIds}::uuid[])${ownerChannel}`]
  if (withTeam) sources.push(`SELECT 'team'::text, m.id, m.created_at FROM team_wa_messages m WHERE m.conversation_id = ANY(${team()}::uuid[])`)
  let older = ''
  if (q.before) {
    const b = add(q.before)
    older = ` WHERE (x.created_at, x.id) < (SELECT k.created_at, k.id FROM (
        SELECT created_at, id FROM owner_support_messages WHERE id = ${b}::uuid AND conversation_id = ANY(${oIds}::uuid[])
        UNION ALL SELECT created_at, id FROM team_wa_messages WHERE id = ${b}::uuid AND conversation_id = ANY(${team()}::uuid[])
      ) k LIMIT 1)`
  }
  const r = await pool().query(
    `SELECT x.src, x.id FROM (${sources.join(' UNION ALL ')}) x${older} ORDER BY x.created_at DESC, x.id DESC LIMIT ${add(q.limit + 1)}`,
    args
  )
  const rows = r.rows as { src: string; id: string }[]
  const [owned, teamed] = await Promise.all([
    ownerMessagesByIds(rows.filter(x => x.src === 'owner').map(x => x.id)),
    teamMessagesByIds(rows.filter(x => x.src === 'team').map(x => x.id)),
  ])
  const byId = new Map<string, PersonMessage>()
  for (const m of owned) byId.set(m.id, { id: m.id, at: m.createdAt, channel: m.channel, number: m.channel === 'whatsapp' ? 'ecom' : null, owner: m })
  for (const m of teamed) byId.set(m.id, { id: m.id, at: m.createdAt, channel: 'whatsapp', number: 'team', team: m })
  const newestFirst = rows.map(x => byId.get(x.id)).filter((m): m is PersonMessage => !!m)
  return toHistoryPage(newestFirst, q.limit, m => m.id)
}
