import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { getTenantSender, PLATFORM_TENANT_ID } from '@/lib/messaging/tenant-senders'
import { olderThanCursor, toHistoryPage, type HistoryPage, type HistoryQuery } from '@/lib/shared/chat-history'
import { isControllerRole, type ControllerRole } from '@/lib/controller-auth/roles'
import { normalizePhone } from '@controller/lib/outreach/phone'
import type {
  TeamWaBlock,
  TeamWaConversation,
  TeamWaDirection,
  TeamWaKind,
  TeamWaMedia,
  TeamWaMessage,
  TeamWaMessageStatus,
  TeamWaSender,
  TeamWaStatus,
  TeamWaView,
} from './types'

// Team WhatsApp tables (platform-only/tables/team-whatsapp.sql), read and written through the control-plane pool.

const pool = () => controlPlanePool()
type Row = Record<string, any>

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())
export const PAGE_SIZE = 30
export const WINDOW_HOURS = 24

const CONV_SELECT = `
  SELECT c.*, COALESCE(c.last_message_at, c.created_at) AS sort_at,
         oc.business_name, oc.owner_name, oc.status AS contact_status, oc.consent_whatsapp_at, oc.opted_out_at,
         u.name AS assignee_name, u.email AS assignee_email, tu.name AS taken_over_by_name, tu.email AS taken_over_by_email,
         EXISTS (SELECT 1 FROM outreach_suppressions s WHERE s.phone = c.phone) AS suppressed
    FROM team_wa_conversations c
    LEFT JOIN outreach_contacts oc ON oc.id = c.contact_id
    LEFT JOIN controller_users u ON u.id = c.assignee_id
    LEFT JOIN controller_users tu ON tu.id = c.taken_over_by`

/** An active Team WhatsApp sender on the platform tenant (never borrowed from another audience). */
export async function hasTeamNumber(): Promise<boolean> {
  try {
    return !!(await getTenantSender(PLATFORM_TENANT_ID, 'whatsapp', 'team'))
  } catch {
    return false
  }
}

/** Why nothing may go out to this chat. A message from them, or consent a member recorded (consent_at), counts as consent to answer. */
export function blockOf(r: Row, hasNumber: boolean): TeamWaBlock {
  if (!hasNumber) return 'no_number'
  if (r.opted_out_at || r.contact_status === 'opted_out') return 'opted_out'
  if (r.suppressed || r.contact_status === 'suppressed') return 'suppressed'
  if (r.contact_id && !r.consent_whatsapp_at && !r.last_inbound_at && !r.consent_at) return 'no_consent'
  return null
}

export const windowOpen = (r: Row, now = Date.now()): boolean =>
  !!r.wa_window_expires_at && new Date(r.wa_window_expires_at).getTime() > now

export function toConversation(r: Row, hasNumber: boolean): TeamWaConversation {
  return {
    id: r.id,
    phone: r.phone,
    contactId: r.contact_id ?? null,
    contactName: r.contact_name ?? r.owner_name ?? null,
    businessName: r.business_name ?? null,
    status: r.status as TeamWaStatus,
    assigneeRole: isControllerRole(r.assignee_role) ? r.assignee_role : null,
    assigneeId: r.assignee_id ?? null,
    assigneeName: r.assignee_name || r.assignee_email || null,
    handoffReason: r.handoff_reason ?? null,
    handoffAt: iso(r.handoff_at),
    takenOverAt: iso(r.taken_over_at),
    takenOverBy: r.taken_over_by ?? null,
    takenOverByName: r.taken_over_by_name || r.taken_over_by_email || null,
    waWindowOpen: windowOpen(r),
    waWindowExpiresAt: iso(r.wa_window_expires_at),
    block: blockOf(r, hasNumber),
    unread: Number(r.unread ?? 0),
    lastMessageAt: iso(r.last_message_at),
    lastPreview: r.last_preview ?? null,
    createdAt: iso(r.created_at)!,
  }
}

const mediaUrl = (conversationId: string, messageId: string) =>
  `/api/admin/ecom/support/team-whatsapp/conversations/${conversationId}/messages/${messageId}/media`
const SENDERS: readonly string[] = ['customer', 'team', 'workflow', 'ai', 'system']
const plain = (v: unknown): Row => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : {})

export function toMessage(r: Row): TeamWaMessage {
  const m = r.media && typeof r.media === 'object' ? (r.media as Row) : null
  const media: TeamWaMedia | null = m
    ? { kind: m.kind ?? 'document', mime: m.mime ?? null, name: m.name ?? null, size: m.size ?? null, url: m.ref ? mediaUrl(r.conversation_id, r.id) : null }
    : null
  return {
    id: r.id,
    conversationId: r.conversation_id,
    direction: r.direction as TeamWaDirection,
    kind: r.kind as TeamWaKind,
    body: r.body ?? null,
    templateSlug: r.template_slug ?? null,
    media,
    status: (r.status ?? null) as TeamWaMessageStatus | null,
    error: r.error ?? null,
    authorId: r.author_id ?? null,
    authorName: r.author_name ?? null,
    sender: (SENDERS.includes(r.sender_kind) ? r.sender_kind : r.direction === 'in' ? 'customer' : 'team') as TeamWaSender,
    workflowId: r.workflow_id ?? null,
    workflowName: r.workflow_name ?? null,
    runId: r.run_id ?? null,
    runHref: r.run_id ? `/workflows/runs/${r.run_id}` : null,
    call: r.kind === 'call' && r.call_id ? callOf(r.call_id, plain(r.meta)) : null,
    createdAt: iso(r.created_at)!,
  }
}

const callOf = (id: string, meta: Row): NonNullable<TeamWaMessage['call']> => ({
  id,
  durationS: meta.durationS == null ? null : Number(meta.durationS),
  outcome: typeof meta.outcome === 'string' ? meta.outcome : null,
  flags: plain(meta.flags),
  href: `/workflows/calls/${id}`,
})

// ---- list ----

export interface Viewer {
  id: string
  role: string
}

export interface ListInput {
  view: TeamWaView
  me: Viewer
  q?: string | null
  cursor?: string | null
  limit?: number
}

// mine: assigned to me, or to my team with no member named; team: handed to my team (any member).
// unassigned: no team and no member. Resolved chats show only under resolved and all. takenOver: a member has the lead;
// automated: nobody has, and workflows or the AI have written in it.
// `me` and `role` bind on first use: Postgres refuses a parameter the query never reads.
type Bound = () => string
const VIEW_SQL: Record<TeamWaView, (me: Bound, role: Bound) => string> = {
  mine: (me, role) => `c.status <> 'resolved' AND (c.assignee_id = ${me()}::uuid OR (c.assignee_id IS NULL AND c.assignee_role = ${role()}))`,
  team: (_me, role) => `c.status <> 'resolved' AND c.assignee_role = ${role()}`,
  unassigned: () => `c.status <> 'resolved' AND c.assignee_id IS NULL AND c.assignee_role IS NULL`,
  open: () => `c.status = 'open'`,
  pending: () => `c.status = 'pending'`,
  resolved: () => `c.status = 'resolved'`,
  takenOver: () => `c.taken_over_at IS NOT NULL`,
  automated: () => `c.taken_over_at IS NULL AND EXISTS (SELECT 1 FROM team_wa_messages x WHERE x.conversation_id = c.id AND x.sender_kind IN ('workflow', 'ai'))`,
  all: () => `TRUE`,
}

export const encodeCursor = (sortAt: string, id: string) => Buffer.from(`${sortAt}|${id}`).toString('base64url')
export function decodeCursor(c: string | null | undefined): { at: string; id: string } | null {
  if (!c) return null
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|')
  return at && id && !Number.isNaN(Date.parse(at)) && /^[0-9a-f-]{36}$/i.test(id) ? { at, id } : null
}

const binder = (args: unknown[]) => (v: unknown) => (args.push(v), `$${args.length}`)
const once = (bind: () => string): Bound => {
  let p: string | null = null
  return () => (p ??= bind())
}

/** Name, business or phone digits. */
function search(q: string | null | undefined, add: (v: unknown) => string): string {
  const t = q?.trim()
  if (!t) return 'TRUE'
  const p = add(`%${t.replace(/[\\%_]/g, m => `\\${m}`)}%`)
  const digits = t.replace(/\D/g, '')
  const byPhone = digits.length >= 3 ? ` OR c.phone LIKE ${add(`%${digits}%`)}` : ''
  return `(c.contact_name ILIKE ${p} OR oc.business_name ILIKE ${p} OR oc.owner_name ILIKE ${p}${byPhone})`
}

export async function listConversations(i: ListInput): Promise<{ conversations: TeamWaConversation[]; counts: Record<TeamWaView, number>; nextCursor: string | null }> {
  const limit = Math.min(Math.max(i.limit ?? PAGE_SIZE, 1), 100)
  const args: unknown[] = []
  const add = binder(args)
  const where = [search(i.q, add), VIEW_SQL[i.view](once(() => add(i.me.id)), once(() => add(i.me.role)))]
  const cur = decodeCursor(i.cursor)
  if (cur) where.push(`(COALESCE(c.last_message_at, c.created_at), c.id) < (${add(cur.at)}::timestamptz, ${add(cur.id)}::uuid)`)
  const [rows, hasNumber, counts] = await Promise.all([
    pool()
      .query(`${CONV_SELECT} WHERE ${where.join(' AND ')} ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC LIMIT ${add(limit + 1)}`, args)
      .then(r => r.rows),
    hasTeamNumber(),
    countViews(i.me, i.q),
  ])
  const more = rows.length > limit
  const shown = rows.slice(0, limit)
  const last = shown[shown.length - 1]
  return {
    conversations: shown.map(r => toConversation(r, hasNumber)),
    counts,
    nextCursor: more && last ? encodeCursor(new Date(last.sort_at).toISOString(), last.id) : null,
  }
}

async function countViews(me: Viewer, q?: string | null): Promise<Record<TeamWaView, number>> {
  const args: unknown[] = []
  const add = binder(args)
  const base = search(q, add)
  const id = once(() => add(me.id))
  const role = once(() => add(me.role))
  const cols = (Object.keys(VIEW_SQL) as TeamWaView[]).map(v => `count(*) FILTER (WHERE ${VIEW_SQL[v](id, role)})::int AS "${v}"`)
  const r = (
    await pool().query(
      `SELECT ${cols.join(', ')} FROM team_wa_conversations c LEFT JOIN outreach_contacts oc ON oc.id = c.contact_id WHERE ${base}`,
      args
    )
  ).rows[0] ?? {}
  return Object.fromEntries((Object.keys(VIEW_SQL) as TeamWaView[]).map(v => [v, Number(r[v] ?? 0)])) as Record<TeamWaView, number>
}

// ---- one conversation ----

export async function getConversationRow(id: string): Promise<Row | null> {
  return (await pool().query(`${CONV_SELECT} WHERE c.id = $1`, [id])).rows[0] ?? null
}

export async function getConversation(id: string): Promise<TeamWaConversation | null> {
  const [r, hasNumber] = await Promise.all([getConversationRow(id), hasTeamNumber()])
  return r ? toConversation(r, hasNumber) : null
}

export interface ConversationPatch {
  status?: TeamWaStatus
  assigneeRole?: ControllerRole | null
  assigneeId?: string | null
  read?: true
}

/** Applies a patch; null when the conversation is gone. Naming a member without a team takes the member's role. */
export async function updateConversation(id: string, p: ConversationPatch): Promise<Row | null> {
  const args: unknown[] = [id]
  const add = binder(args)
  const sets: string[] = []
  if (p.status) sets.push(`status = ${add(p.status)}`)
  if (p.assigneeRole !== undefined) sets.push(`assignee_role = ${add(p.assigneeRole)}`)
  if (p.assigneeId !== undefined) {
    sets.push(`assignee_id = ${add(p.assigneeId)}::uuid`)
    if (p.assigneeId && p.assigneeRole === undefined) {
      sets.push(`assignee_role = COALESCE((SELECT role FROM controller_users WHERE id = ${add(p.assigneeId)}::uuid), assignee_role)`)
    }
  }
  if (p.read) sets.push(`unread = 0`, `last_read_at = now()`)
  if (!sets.length) return getConversationRow(id)
  const r = await pool().query(`UPDATE team_wa_conversations SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 RETURNING id`, args)
  return r.rows[0] ? getConversationRow(id) : null
}

/** The newest inbound provider message id, for the read receipt when a member opens the chat. */
export async function lastInboundProviderId(conversationId: string): Promise<string | null> {
  const r = await pool().query(
    `SELECT provider_message_id FROM team_wa_messages
      WHERE conversation_id = $1 AND direction = 'in' AND provider_message_id IS NOT NULL
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [conversationId]
  )
  return r.rows[0]?.provider_message_id ?? null
}

// ---- messages ----

export async function messagesPage(conversationId: string, q: HistoryQuery): Promise<HistoryPage<TeamWaMessage>> {
  const args: unknown[] = [conversationId, q.limit + 1]
  let older = ''
  if (q.before) {
    args.push(q.before)
    older = ` AND ${olderThanCursor('team_wa_messages', 'm', 3, 'c.conversation_id = $1')}`
  }
  const r = await pool().query(
    `SELECT m.*, w.name AS workflow_name FROM team_wa_messages m LEFT JOIN workflows w ON w.id = m.workflow_id
      WHERE m.conversation_id = $1${older} ORDER BY m.created_at DESC, m.id DESC LIMIT $2`,
    args
  )
  return toHistoryPage(r.rows.map(toMessage), q.limit, m => m.id)
}

/** Messages by id, in no order (the Support person timeline orders them). */
export async function messagesByIds(ids: string[]): Promise<TeamWaMessage[]> {
  if (!ids.length) return []
  const r = await pool().query(
    `SELECT m.*, w.name AS workflow_name FROM team_wa_messages m LEFT JOIN workflows w ON w.id = m.workflow_id WHERE m.id = ANY($1::uuid[])`,
    [ids]
  )
  return r.rows.map(toMessage)
}

export async function getMessageRow(conversationId: string, messageId: string): Promise<Row | null> {
  const r = await pool().query(`SELECT * FROM team_wa_messages WHERE id = $1 AND conversation_id = $2`, [messageId, conversationId])
  return r.rows[0] ?? null
}

export interface NewMessage {
  conversationId: string
  direction: TeamWaDirection
  kind: TeamWaKind
  body?: string | null
  templateSlug?: string | null
  media?: { kind: TeamWaMedia['kind']; mime: string | null; name: string | null; size: number | null; ref: string } | null
  provider?: string | null
  providerMessageId?: string | null
  status?: TeamWaMessageStatus | null
  error?: string | null
  authorId?: string | null
  authorName?: string | null
  /** Default: the lead for inbound, the platform for system entries, else the team. */
  sender?: TeamWaSender
}

const senderOf = (m: NewMessage): TeamWaSender => m.sender ?? (m.kind === 'system' ? 'system' : m.direction === 'in' ? 'customer' : 'team')

const previewOf = (m: NewMessage): string | null => {
  const text = (m.body ?? '').trim()
  if (text) return text.slice(0, 160)
  return m.media ? `[${m.media.kind}]` : null
}

/** Stores a message and moves the chat's preview. A provider id seen before is ignored (null): webhooks retry. */
export async function insertMessage(m: NewMessage): Promise<TeamWaMessage | null> {
  const r = await pool().query(
    `INSERT INTO team_wa_messages (conversation_id, direction, kind, body, template_slug, media, provider, provider_message_id, status, error, author_id, author_name, sender_kind)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (provider_message_id) WHERE provider_message_id IS NOT NULL DO NOTHING
     RETURNING *`,
    [
      m.conversationId,
      m.direction,
      m.kind,
      m.body ?? null,
      m.templateSlug ?? null,
      m.media ? JSON.stringify(m.media) : null,
      m.provider ?? null,
      m.providerMessageId ?? null,
      m.status ?? null,
      m.error ?? null,
      m.authorId ?? null,
      m.authorName ?? null,
      senderOf(m),
    ]
  )
  const row = r.rows[0]
  if (!row) return null
  // Notes are internal: they never move the preview the list shows.
  if (m.kind !== 'note') {
    await pool().query(`UPDATE team_wa_conversations SET last_message_at = $2, last_preview = $3, updated_at = now() WHERE id = $1`, [
      m.conversationId,
      row.created_at,
      previewOf(m),
    ])
  }
  return toMessage(row)
}

/** A provider message already stored: a webhook retry. */
export async function seenProviderId(providerMessageId: string): Promise<boolean> {
  const r = await pool().query(`SELECT 1 FROM team_wa_messages WHERE provider_message_id = $1`, [providerMessageId])
  return (r.rowCount ?? r.rows.length) > 0
}

/** Records what the provider said about a send we stored first. */
export async function settleMessage(id: string, s: { status: TeamWaMessageStatus; provider?: string | null; providerMessageId?: string | null; error?: string | null }): Promise<TeamWaMessage | null> {
  const r = await pool().query(
    `UPDATE team_wa_messages SET status = $2, provider = COALESCE($3, provider), provider_message_id = COALESCE($4, provider_message_id), error = $5
      WHERE id = $1 RETURNING *`,
    [id, s.status, s.provider ?? null, s.providerMessageId ?? null, s.error ?? null]
  )
  return r.rows[0] ? toMessage(r.rows[0]) : null
}

// ---- open by phone ----

/** E.164: India through the outreach rule, any other number as +digits. */
export function phoneOf(raw: string): string | null {
  const bare = raw.replace(/^whatsapp:/i, '').trim()
  const e164 = normalizePhone(bare)
  if (e164) return e164
  const digits = bare.replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null
}


/** The outreach contact with this phone, if any: id and a display name. */
export async function contactByPhone(phone: string): Promise<{ id: string; name: string | null; language: string | null } | null> {
  const r = await pool().query(
    `SELECT id, owner_name, business_name, language FROM outreach_contacts WHERE phone = $1 ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
    [phone]
  )
  const c = r.rows[0]
  return c ? { id: c.id, name: c.owner_name || c.business_name || null, language: c.language ?? null } : null
}

export interface OpenInput {
  phone: string
  /** The outreach contact, when the caller knows it (a hand-off); otherwise found by phone. */
  contact?: { id: string; name: string | null } | null
  /** The person's own WhatsApp name, when the outreach contact has none. */
  profileName?: string | null
  /** A chat they wrote into: the window opens, unread goes up and a resolved chat reopens. */
  inbound?: boolean
}

/** The chat for an E.164 phone, created on first contact and linked to the outreach contact with that phone. */
export async function upsertConversation(i: OpenInput): Promise<Row> {
  const contact = i.contact ?? (await contactByPhone(i.phone))
  const name = contact?.name ?? (i.profileName?.trim() || null)
  const inbound = !!i.inbound
  const r = await pool().query(
    `INSERT INTO team_wa_conversations (phone, contact_id, contact_name, wa_window_expires_at, last_inbound_at, unread)
     VALUES ($1, $2, $3, CASE WHEN $4::boolean THEN now() + interval '${WINDOW_HOURS} hours' END, CASE WHEN $4::boolean THEN now() END, CASE WHEN $4::boolean THEN 1 ELSE 0 END)
     ON CONFLICT (phone) DO UPDATE SET
       contact_id = COALESCE(team_wa_conversations.contact_id, EXCLUDED.contact_id),
       contact_name = COALESCE(EXCLUDED.contact_name, team_wa_conversations.contact_name),
       wa_window_expires_at = CASE WHEN $4::boolean THEN now() + interval '${WINDOW_HOURS} hours' ELSE team_wa_conversations.wa_window_expires_at END,
       last_inbound_at = CASE WHEN $4::boolean THEN now() ELSE team_wa_conversations.last_inbound_at END,
       unread = team_wa_conversations.unread + CASE WHEN $4::boolean THEN 1 ELSE 0 END,
       status = CASE WHEN $4::boolean AND team_wa_conversations.status = 'resolved' THEN 'open' ELSE team_wa_conversations.status END,
       updated_at = now()
     RETURNING id`,
    [i.phone, contact?.id ?? null, name, inbound]
  )
  return (await getConversationRow(r.rows[0].id))!
}

/** A member confirmed the person agreed to be written to (Support → New conversation with a typed number): who and when. */
export async function recordConsent(id: string, by: string): Promise<void> {
  await pool().query(`UPDATE team_wa_conversations SET consent_at = COALESCE(consent_at, now()), consent_by = COALESCE(consent_by, $2::uuid), updated_at = now() WHERE id = $1`, [id, by])
}

export interface HandoffAssign {
  reason: string
  runId: string | null
  role: ControllerRole | null
  memberId: string | null
}

/** Hands a chat to a team or member: reopens it, records why, and takes the lead over from the workflow (by nobody yet). */
export async function assignHandoff(id: string, a: HandoffAssign): Promise<Row | null> {
  await pool().query(
    `UPDATE team_wa_conversations SET status = 'open', assignee_role = $2, assignee_id = $3::uuid,
            handoff_reason = $4, handoff_run_id = $5::uuid, handoff_at = now(),
            taken_over_at = COALESCE(taken_over_at, now()), updated_at = now()
      WHERE id = $1`,
    [id, a.role, a.memberId, a.reason, a.runId]
  )
  return getConversationRow(id)
}

// ---- members ----

export interface TeamMember {
  id: string
  name: string
  role: ControllerRole
}

/** Active controller members, optionally one team. */
export async function listMembers(role?: ControllerRole | null): Promise<TeamMember[]> {
  const r = await pool().query(
    `SELECT id, name, email, role FROM controller_users WHERE status = 'active'${role ? ' AND role = $1' : ''} ORDER BY COALESCE(name, email)`,
    role ? [role] : []
  )
  return r.rows.filter(m => isControllerRole(m.role)).map(m => ({ id: m.id, name: m.name || m.email || 'Member', role: m.role }))
}

export async function getMember(id: string): Promise<TeamMember | null> {
  const r = await pool().query(`SELECT id, name, email, role FROM controller_users WHERE id = $1 AND status = 'active'`, [id])
  const m = r.rows[0]
  return m && isControllerRole(m.role) ? { id: m.id, name: m.name || m.email || 'Member', role: m.role } : null
}
