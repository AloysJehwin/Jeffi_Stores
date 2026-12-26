import 'server-only'
import { randomBytes } from 'node:crypto'
import { controlPlanePool } from '@/lib/tenant-registry'
import { olderThanCursor, toHistoryPage, type HistoryPage, type HistoryQuery } from '@/lib/shared/chat-history'
import type {
  CannedReply,
  MessageStatus,
  OwnerConversation,
  OwnerMessage,
  SupportAttachment,
  SupportChannel,
  SupportCounts,
  SupportStatus,
  SupportView,
  TenantOption,
} from './types'

// The owner inbox tables (control plane, tables/owner-support.sql). Everything here reads and writes through the
// control-plane pool, which is the flagship DB.

const pool = () => controlPlanePool()
type Row = Record<string, any>

const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())
const last10 = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10)
/** A reopened conversation: an owner writing again within this many days continues the resolved one. */
export const REOPEN_DAYS = 7
export const PAGE_SIZE = 30

export const newReplyToken = () => randomBytes(12).toString('hex')

const CONV_SELECT = `
  SELECT c.*, o.name AS owner_name, o.email AS owner_email, t.display_name AS tenant_name, t.slug AS tenant_slug,
         COALESCE(c.last_message_at, c.created_at) AS sort_at,
         lm.sender AS lm_sender, lm.kind AS lm_kind, lm.body AS lm_body, lm.created_at AS lm_at
    FROM owner_support_conversations c
    LEFT JOIN owners o ON o.id = c.owner_id
    LEFT JOIN tenants t ON t.id = c.tenant_id
    LEFT JOIN LATERAL (
      SELECT sender, kind, body, created_at FROM owner_support_messages m
       WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1
    ) lm ON true`

/**
 * Display names for assignees. TODO(controller_users): read them from controller_users once the controller identity
 * branch merges; until then nobody can be assigned, so there is nothing to name.
 */
async function assigneeNames(_ids: (string | null)[]): Promise<Map<string, string>> {
  return new Map()
}

export function toConversation(r: Row, names: Map<string, string> = new Map()): OwnerConversation {
  return {
    id: r.id,
    ownerId: r.owner_id ?? null,
    ownerName: r.owner_name ?? null,
    ownerEmail: r.owner_email ?? null,
    tenantId: r.tenant_id ?? null,
    tenantName: r.tenant_name ?? null,
    tenantSlug: r.tenant_slug ?? null,
    channel: r.channel,
    subject: r.subject ?? null,
    contactName: r.contact_name ?? null,
    contactPhone: r.contact_phone ?? null,
    contactEmail: r.contact_email ?? null,
    status: r.status,
    assigneeId: r.assignee_controller_user_id ?? null,
    assigneeName: r.assignee_controller_user_id ? names.get(r.assignee_controller_user_id) || null : null,
    waWindowOpen: !!r.wa_window_expires_at && new Date(r.wa_window_expires_at).getTime() > Date.now(),
    unread: Number(r.unread_count) || 0,
    lastMessageAt: iso(r.last_message_at),
    lastMessage: r.lm_at ? { sender: r.lm_sender, kind: r.lm_kind, text: String(r.lm_body ?? '').slice(0, 160), at: iso(r.lm_at)! } : null,
    createdAt: iso(r.created_at)!,
  }
}

/** The provider a send stored outside production carries (captureMode): nothing left. */
export const CAPTURE_PROVIDER = 'capture'
export const TEMPLATE_PROVIDER = 'whatsapp-template'

export function toMessage(r: Row): OwnerMessage {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    sender: r.sender,
    kind: r.kind,
    channel: r.channel,
    body: r.body,
    authorId: r.author_controller_user_id ?? null,
    authorName: r.author_name ?? null,
    status: r.provider === CAPTURE_PROVIDER && r.status === 'sent' ? 'captured' : r.status,
    error: r.error ?? null,
    aiDrafted: !!r.ai_drafted,
    viaTemplate: r.provider === TEMPLATE_PROVIDER,
    attachments: Array.isArray(r.attachments) ? r.attachments : [],
    createdAt: iso(r.created_at)!,
  }
}

async function withNames(rows: Row[]): Promise<OwnerConversation[]> {
  const names = await assigneeNames(rows.map(r => r.assignee_controller_user_id))
  return rows.map(r => toConversation(r, names))
}

export async function getConversation(id: string): Promise<OwnerConversation | null> {
  const r = await pool().query(`${CONV_SELECT} WHERE c.id = $1`, [id])
  return r.rows[0] ? (await withNames(r.rows))[0] : null
}

/** The raw row: contact details, reply token and email threading for delivery. */
export async function getConversationRow(id: string): Promise<Row | null> {
  const r = await pool().query(`SELECT * FROM owner_support_conversations WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

export async function listMessages(conversationId: string, opts: { notes?: boolean } = {}): Promise<OwnerMessage[]> {
  const r = await pool().query(
    `SELECT * FROM owner_support_messages WHERE conversation_id = $1 ${opts.notes === false ? `AND kind = 'message'` : ''} ORDER BY created_at, id`,
    [conversationId]
  )
  return r.rows.map(toMessage)
}

/** One page of the thread with its notes, for the inbox (lib/shared/chat-history): newest first in the query, oldest first back. */
export async function listMessagesPage(conversationId: string, q: HistoryQuery): Promise<HistoryPage<OwnerMessage>> {
  const params: unknown[] = [conversationId]
  let where = 'm.conversation_id = $1'
  if (q.before) {
    params.push(q.before)
    where += ` AND ${olderThanCursor('owner_support_messages', 'm', params.length, 'c.conversation_id = $1')}`
  }
  params.push(q.limit + 1)
  const r = await pool().query(`SELECT m.* FROM owner_support_messages m WHERE ${where} ORDER BY m.created_at DESC, m.id DESC LIMIT $${params.length}`, params)
  return toHistoryPage(r.rows.map(toMessage), q.limit, m => m.id)
}

/** Messages by id, in no order (the person timeline orders them). */
export async function messagesByIds(ids: string[]): Promise<OwnerMessage[]> {
  if (!ids.length) return []
  const r = await pool().query(`SELECT * FROM owner_support_messages WHERE id = ANY($1::uuid[])`, [ids])
  return r.rows.map(toMessage)
}

export async function getMessage(id: string): Promise<OwnerMessage | null> {
  const r = await pool().query(`SELECT * FROM owner_support_messages WHERE id = $1`, [id])
  return r.rows[0] ? toMessage(r.rows[0]) : null
}

// ---- matching an owner ----

export interface OwnerMatch {
  ownerId: string
  tenantId: string | null
  name: string | null
  email: string
}

/** The owner whose KYC mobile or store WhatsApp/phone is this number (last 10 digits), most recently updated first. */
export async function findOwnerByPhone(phone: string): Promise<OwnerMatch | null> {
  const d = last10(phone)
  if (d.length < 10) return null
  const digits = (col: string) => `right(regexp_replace(COALESCE(${col}, ''), '\\D', '', 'g'), 10)`
  const r = await pool().query(
    `SELECT k.owner_id, k.tenant_id, o.name, o.email
       FROM tenant_kyc k JOIN owners o ON o.id = k.owner_id
      WHERE ${digits('k.mobile')} = $1 OR ${digits(`k.store_profile->>'whatsapp'`)} = $1 OR ${digits(`k.store_profile->>'phone'`)} = $1
      ORDER BY (${digits('k.mobile')} = $1) DESC, k.updated_at DESC
      LIMIT 1`,
    [d]
  )
  const x = r.rows[0]
  return x ? { ownerId: x.owner_id, tenantId: x.tenant_id ?? null, name: x.name ?? null, email: x.email } : null
}

/** The owner with this sign-in email, and their store when they have exactly one. */
export async function findOwnerByEmail(email: string): Promise<OwnerMatch | null> {
  const r = await pool().query(`SELECT id, name, email FROM owners WHERE lower(email) = lower($1) LIMIT 1`, [email.trim()])
  const o = r.rows[0]
  if (!o) return null
  const t = await pool().query(`SELECT tenant_id FROM owner_tenants WHERE owner_id = $1 ORDER BY created_at LIMIT 2`, [o.id])
  return { ownerId: o.id, tenantId: t.rows.length === 1 ? t.rows[0].tenant_id : null, name: o.name ?? null, email: o.email }
}

// ---- writing ----

export interface OpenInput {
  ownerId: string | null
  tenantId: string | null
  channel: SupportChannel
  contactName?: string | null
  contactPhone?: string | null
  contactEmail?: string | null
  subject?: string | null
}

/**
 * The conversation an owner's new message belongs to: their open/pending one (same store, or one not tied to a store
 * yet), one resolved in the last REOPEN_DAYS, else a new one. Unknown contacts are matched by phone or email.
 */
export async function openConversation(i: OpenInput): Promise<Row> {
  const recent = `(c.status <> 'resolved' OR c.resolved_at > now() - make_interval(days => ${REOPEN_DAYS}))`
  let found: Row | undefined
  if (i.ownerId) {
    found = (
      await pool().query(
        `SELECT c.* FROM owner_support_conversations c
          WHERE c.owner_id = $1 AND ${recent} AND ($2::uuid IS NULL OR c.tenant_id IS NULL OR c.tenant_id = $2)
          ORDER BY (c.status <> 'resolved') DESC, (c.tenant_id IS NOT DISTINCT FROM $2::uuid) DESC, COALESCE(c.last_message_at, c.created_at) DESC
          LIMIT 1`,
        [i.ownerId, i.tenantId]
      )
    ).rows[0]
  } else if (i.contactPhone && last10(i.contactPhone).length === 10) {
    found = (
      await pool().query(
        `SELECT c.* FROM owner_support_conversations c
          WHERE c.owner_id IS NULL AND right(regexp_replace(COALESCE(c.contact_phone, ''), '\\D', '', 'g'), 10) = $1 AND ${recent}
          ORDER BY (c.status <> 'resolved') DESC, COALESCE(c.last_message_at, c.created_at) DESC LIMIT 1`,
        [last10(i.contactPhone)]
      )
    ).rows[0]
  } else if (i.contactEmail) {
    found = (
      await pool().query(
        `SELECT c.* FROM owner_support_conversations c
          WHERE c.owner_id IS NULL AND lower(c.contact_email) = lower($1) AND ${recent}
          ORDER BY (c.status <> 'resolved') DESC, COALESCE(c.last_message_at, c.created_at) DESC LIMIT 1`,
        [i.contactEmail]
      )
    ).rows[0]
  }
  if (found) {
    const r = await pool().query(
      `UPDATE owner_support_conversations
          SET channel = $2, tenant_id = COALESCE(tenant_id, $3), contact_name = COALESCE(contact_name, $4),
              contact_phone = COALESCE($5, contact_phone), contact_email = COALESCE($6, contact_email),
              subject = COALESCE(subject, $7), updated_at = now()
        WHERE id = $1 RETURNING *`,
      [found.id, i.channel, i.tenantId, i.contactName ?? null, i.contactPhone ?? null, i.contactEmail ?? null, i.subject ?? null]
    )
    return r.rows[0]
  }
  const r = await pool().query(
    `INSERT INTO owner_support_conversations (owner_id, tenant_id, channel, contact_name, contact_phone, contact_email, subject, reply_token)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [i.ownerId, i.tenantId, i.channel, i.contactName ?? null, i.contactPhone ?? null, i.contactEmail ?? null, i.subject ?? null, newReplyToken()]
  )
  return r.rows[0]
}

export interface OwnerMessageInput {
  conversationId: string
  channel: SupportChannel
  body: string
  provider?: string | null
  providerMessageId?: string | null
  attachments?: SupportAttachment[]
  emailMessageId?: string | null
}

/** An owner's message; reopens the conversation. Null when the provider already delivered this one (webhook retry). */
export async function addOwnerMessage(m: OwnerMessageInput): Promise<OwnerMessage | null> {
  const r = await pool().query(
    `INSERT INTO owner_support_messages (conversation_id, sender, kind, channel, body, status, provider, provider_message_id, attachments)
     VALUES ($1, 'owner', 'message', $2, $3, 'received', $4, $5, $6::jsonb)
     ON CONFLICT (provider, provider_message_id) WHERE (sender = 'owner' AND provider_message_id IS NOT NULL) DO NOTHING
     RETURNING *`,
    [m.conversationId, m.channel, m.body, m.provider ?? null, m.providerMessageId ?? null, JSON.stringify(m.attachments ?? [])]
  )
  if (!r.rows[0]) return null
  await pool().query(
    `UPDATE owner_support_conversations
        SET status = 'open', resolved_at = NULL, unread_count = unread_count + 1,
            last_message_at = now(), last_owner_message_at = now(), updated_at = now(),
            wa_window_expires_at = CASE WHEN $2 = 'whatsapp' THEN now() + interval '24 hours' ELSE wa_window_expires_at END,
            last_email_message_id = COALESCE($3, last_email_message_id)
      WHERE id = $1`,
    [m.conversationId, m.channel, m.emailMessageId ?? null]
  )
  return toMessage(r.rows[0])
}

export interface TeamMessageInput {
  conversationId: string
  channel: SupportChannel
  kind: 'message' | 'note'
  body: string
  /** controller_users.id; null until controller users exist. */
  authorId: string | null
  authorName: string | null
  aiDrafted?: boolean
}

/** A team reply (status sending until delivery settles it) or an internal note. */
export async function addTeamMessage(m: TeamMessageInput): Promise<OwnerMessage> {
  const r = await pool().query(
    `INSERT INTO owner_support_messages (conversation_id, sender, kind, channel, body, author_controller_user_id, author_name, status, ai_drafted)
     VALUES ($1, 'admin', $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [m.conversationId, m.kind, m.channel, m.body, m.authorId, m.authorName, m.kind === 'note' ? 'internal' : 'sending', !!m.aiDrafted]
  )
  await pool().query(`UPDATE owner_support_conversations SET last_message_at = now(), updated_at = now() WHERE id = $1`, [m.conversationId])
  return toMessage(r.rows[0])
}

/** A line from the system in the thread (never sent), e.g. an unverified email sender. */
export async function addSystemNote(conversationId: string, channel: SupportChannel, body: string): Promise<void> {
  await pool().query(
    `INSERT INTO owner_support_messages (conversation_id, sender, kind, channel, body, status) VALUES ($1, 'system', 'note', $2, $3, 'internal')`,
    [conversationId, channel, body]
  )
}

export async function setMessageStatus(
  id: string,
  status: MessageStatus,
  extra: { error?: string | null; provider?: string | null; providerMessageId?: string | null } = {}
): Promise<OwnerMessage | null> {
  const r = await pool().query(
    `UPDATE owner_support_messages SET status = $2, error = $3, provider = COALESCE($4, provider), provider_message_id = COALESCE($5, provider_message_id)
      WHERE id = $1 RETURNING *`,
    [id, status, extra.error ?? null, extra.provider ?? null, extra.providerMessageId ?? null]
  )
  return r.rows[0] ? toMessage(r.rows[0]) : null
}

export interface ConversationPatch {
  status?: SupportStatus
  /** controller_users.id. TODO(controller_users): check it exists once the table is here. */
  assigneeId?: string | null
  tenantId?: string | null
}

export async function updateConversation(id: string, p: ConversationPatch): Promise<OwnerConversation | null> {
  const sets: string[] = []
  const args: unknown[] = [id]
  const set = (col: string, v: unknown) => {
    args.push(v)
    sets.push(`${col} = $${args.length}`)
  }
  if (p.status !== undefined) {
    set('status', p.status)
    sets.push(p.status === 'resolved' ? 'resolved_at = now()' : 'resolved_at = NULL')
  }
  if (p.assigneeId !== undefined) set('assignee_controller_user_id', p.assigneeId)
  if (p.tenantId !== undefined) set('tenant_id', p.tenantId)
  if (sets.length) await pool().query(`UPDATE owner_support_conversations SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, args)
  return getConversation(id)
}

/** A contact matched to an owner later (by number or email, as an inbound message would be): their Help chat shows it. */
export async function linkOwner(id: string, ownerId: string): Promise<void> {
  await pool().query(`UPDATE owner_support_conversations SET owner_id = $2, updated_at = now() WHERE id = $1 AND owner_id IS NULL`, [id, ownerId])
}

/** A team reply that went out: the conversation now waits on the owner. */
export async function markAwaitingOwner(id: string): Promise<void> {
  await pool().query(`UPDATE owner_support_conversations SET status = 'pending', updated_at = now() WHERE id = $1 AND status = 'open'`, [id])
}

export async function markRead(id: string): Promise<void> {
  await pool().query(`UPDATE owner_support_conversations SET unread_count = 0 WHERE id = $1 AND unread_count <> 0`, [id])
}

// ---- the inbox list ----

export interface ListInput {
  view: SupportView
  /** The caller's controller_users.id ("Mine"); null until controller users exist. */
  me: string | null
  q?: string | null
  channel?: SupportChannel | null
  tenantId?: string | null
  cursor?: string | null
  limit?: number
}

const VIEW_SQL: Record<SupportView, (me: string) => string> = {
  unassigned: () => `c.status = 'open' AND c.assignee_controller_user_id IS NULL`,
  mine: me => `c.assignee_controller_user_id = ${me}::uuid AND c.status <> 'resolved'`,
  open: () => `c.status = 'open'`,
  pending: () => `c.status = 'pending'`,
  resolved: () => `c.status = 'resolved'`,
  all: () => `TRUE`,
}

export const encodeCursor = (sortAt: string, id: string) => Buffer.from(`${sortAt}|${id}`).toString('base64url')
export function decodeCursor(c: string | null | undefined): { at: string; id: string } | null {
  if (!c) return null
  const [at, id] = Buffer.from(c, 'base64url').toString().split('|')
  return at && id && !Number.isNaN(Date.parse(at)) && /^[0-9a-f-]{36}$/i.test(id) ? { at, id } : null
}

/** Filters shared by the page and the counts; `add` binds a value and returns its placeholder. */
function filters(i: ListInput, add: (v: unknown) => string): string {
  const where: string[] = []
  if (i.channel) where.push(`c.channel = ${add(i.channel)}`)
  if (i.tenantId) where.push(`c.tenant_id = ${add(i.tenantId)}::uuid`)
  const q = i.q?.trim()
  if (q) {
    const p = add(`%${q.replace(/[\\%_]/g, m => `\\${m}`)}%`)
    where.push(
      `(o.name ILIKE ${p} OR o.email ILIKE ${p} OR c.contact_name ILIKE ${p} OR c.contact_phone ILIKE ${p} OR c.contact_email ILIKE ${p}
        OR t.display_name ILIKE ${p} OR t.slug ILIKE ${p} OR c.subject ILIKE ${p}
        OR EXISTS (SELECT 1 FROM owner_support_messages s WHERE s.conversation_id = c.id AND s.body ILIKE ${p}))`
    )
  }
  return where.length ? where.join(' AND ') : 'TRUE'
}

const binder = (args: unknown[]) => (v: unknown) => (args.push(v), `$${args.length}`)

export async function listConversations(i: ListInput): Promise<{ conversations: OwnerConversation[]; counts: SupportCounts; nextCursor: string | null }> {
  const limit = Math.min(Math.max(i.limit ?? PAGE_SIZE, 1), 100)
  const args: unknown[] = []
  const add = binder(args)
  const page = [filters(i, add), VIEW_SQL[i.view](i.view === 'mine' ? add(i.me) : '')]
  const cur = decodeCursor(i.cursor)
  if (cur) page.push(`(COALESCE(c.last_message_at, c.created_at), c.id) < (${add(cur.at)}::timestamptz, ${add(cur.id)}::uuid)`)
  const rows = (
    await pool().query(
      `${CONV_SELECT} WHERE ${page.join(' AND ')} ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC LIMIT ${add(limit + 1)}`,
      args
    )
  ).rows
  const more = rows.length > limit
  const shown = rows.slice(0, limit)

  const cargs: unknown[] = []
  const cadd = binder(cargs)
  const base = filters(i, cadd)
  const me = cadd(i.me)
  const counted = (
    await pool().query(
      `SELECT count(*) FILTER (WHERE ${VIEW_SQL.unassigned('')})::int AS unassigned,
              count(*) FILTER (WHERE ${VIEW_SQL.mine(me)})::int AS mine,
              count(*) FILTER (WHERE ${VIEW_SQL.open('')})::int AS open,
              count(*) FILTER (WHERE ${VIEW_SQL.pending('')})::int AS pending
         FROM owner_support_conversations c
         LEFT JOIN owners o ON o.id = c.owner_id
         LEFT JOIN tenants t ON t.id = c.tenant_id
        WHERE ${base}`,
      cargs
    )
  ).rows[0]
  const lastRow = shown[shown.length - 1]
  return {
    conversations: await withNames(shown),
    counts: { unassigned: counted?.unassigned ?? 0, mine: counted?.mine ?? 0, open: counted?.open ?? 0, pending: counted?.pending ?? 0 },
    nextCursor: more && lastRow ? encodeCursor(new Date(lastRow.sort_at).toISOString(), lastRow.id) : null,
  }
}

/** A store's conversations, newest first (Tenant 360). */
export async function tenantConversations(tenantId: string, limit = 10): Promise<OwnerConversation[]> {
  const r = await pool().query(`${CONV_SELECT} WHERE c.tenant_id = $1 ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT $2`, [tenantId, limit])
  return withNames(r.rows)
}

/** The owner's latest conversation about this store, for the Help chat. */
export async function ownerConversationRow(ownerId: string, tenantId: string): Promise<Row | null> {
  const r = await pool().query(
    `SELECT * FROM owner_support_conversations WHERE owner_id = $1 AND tenant_id = $2 ORDER BY COALESCE(last_message_at, created_at) DESC LIMIT 1`,
    [ownerId, tenantId]
  )
  return r.rows[0] ?? null
}

// ---- canned replies ----

const toCanned = (r: Row): CannedReply => ({ id: r.id, title: r.title, body: r.body, updatedAt: iso(r.updated_at)! })

export async function listCanned(): Promise<CannedReply[]> {
  return (await pool().query(`SELECT * FROM owner_support_canned_replies ORDER BY lower(title), id`)).rows.map(toCanned)
}

/** createdBy: controller_users.id, null until controller users exist. */
export async function createCanned(title: string, body: string, createdBy: string | null): Promise<CannedReply> {
  const r = await pool().query(`INSERT INTO owner_support_canned_replies (title, body, created_by_controller_user_id) VALUES ($1, $2, $3) RETURNING *`, [title, body, createdBy])
  return toCanned(r.rows[0])
}

export async function updateCanned(id: string, p: { title?: string; body?: string }): Promise<CannedReply | null> {
  const r = await pool().query(
    `UPDATE owner_support_canned_replies SET title = COALESCE($2, title), body = COALESCE($3, body), updated_at = now() WHERE id = $1 RETURNING *`,
    [id, p.title ?? null, p.body ?? null]
  )
  return r.rows[0] ? toCanned(r.rows[0]) : null
}

export async function deleteCanned(id: string): Promise<boolean> {
  return ((await pool().query(`DELETE FROM owner_support_canned_replies WHERE id = $1`, [id])).rowCount ?? 0) > 0
}

// ---- stores, for the inline search ----

export async function searchTenants(q: string, limit = 8): Promise<TenantOption[]> {
  const term = q.trim()
  const like = `%${term.replace(/[\\%_]/g, m => `\\${m}`)}%`
  const r = await pool().query(
    `SELECT t.id, t.slug, t.display_name, t.status, oe.email AS owner_email
       FROM tenants t
       LEFT JOIN LATERAL (SELECT o.email FROM owner_tenants ot JOIN owners o ON o.id = ot.owner_id WHERE ot.tenant_id = t.id ORDER BY ot.created_at LIMIT 1) oe ON true
      WHERE $1 = '' OR t.slug ILIKE $2 OR t.display_name ILIKE $2 OR oe.email ILIKE $2
      ORDER BY (t.slug ILIKE $3) DESC, t.created_at DESC
      LIMIT $4`,
    [term, like, `${term}%`, limit]
  )
  return r.rows.map((x: Row) => ({ id: x.id, slug: x.slug, name: x.display_name, status: x.status, ownerEmail: x.owner_email ?? null }))
}

export async function tenantExists(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false
  return !!(await pool().query(`SELECT 1 FROM tenants WHERE id = $1`, [id])).rows[0]
}
