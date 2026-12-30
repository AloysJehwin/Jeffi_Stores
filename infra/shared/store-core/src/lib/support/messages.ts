import 'server-only'
import { query, queryOne, queryMany } from '@/lib/shared/db'
import { publishSupportEvent } from './events'
import type { SessionRow } from './sessions'
import type {
  AttachmentKind,
  MessageStatus,
  QuotedMessage,
  SupportAttachment,
  SupportChannel,
  SupportMessage,
  SupportPayload,
  SupportSender,
} from './types'

export interface AttachmentInput {
  driveFileId: string | null
  kind: AttachmentKind
  mime: string
  name: string
  size: number
  width?: number | null
  height?: number | null
  duration?: number | null
}

export interface PostInput {
  session: SessionRow
  sender: SupportSender
  text: string
  adminId?: string | null
  channel?: SupportChannel
  clientId?: string | null
  payloads?: SupportPayload[]
  attachments?: AttachmentInput[]
  lang?: string | null
  translations?: Record<string, string>
  status?: MessageStatus
  provider?: string | null
  providerSid?: string | null
  /** Skip outbound delivery (WhatsApp relay, emails) — e.g. a message that arrived from WhatsApp. */
  inbound?: boolean
  /** The record this message is about (a reply to an order, quotation...). */
  replyContextId?: string | null
  entityType?: string | null
  entityId?: string | null
  emailMessageId?: string | null
  /** WhatsApp inbox: phone = sent from the WhatsApp Business app (echo), history = imported, auto = the AI's auto-reply. */
  origin?: 'phone' | 'history' | 'auto' | null
  /** When it was written (history import); default now. */
  createdAt?: string | null
  /** History import: no session bump, no realtime event, no delivery. */
  quiet?: boolean
  /** The message this one quotes (WhatsApp reply); must be in the same chat. */
  replyToId?: string | null
}

const MESSAGE_SELECT = `
  SELECT m.*, NULLIF(trim(concat_ws(' ', au.first_name, au.last_name)), '') AS admin_display,
         COALESCE(json_agg(json_build_object(
           'id', a.id, 'kind', a.kind, 'mime', a.mime_type, 'name', a.name, 'size', a.size_bytes,
           'width', a.width, 'height', a.height, 'duration', a.duration_seconds, 'thumb', df.thumbnail_key IS NOT NULL,
           'transcript', a.transcript
         ) ORDER BY a.created_at) FILTER (WHERE a.id IS NOT NULL), '[]') AS attachments,
         (SELECT json_build_object(
                   'id', q.id, 'sender', q.sender, 'text', q.message, 'origin', q.origin,
                   'admin', NULLIF(trim(concat_ws(' ', qu.first_name, qu.last_name)), ''),
                   'kind', (SELECT qa.kind FROM support_message_attachments qa WHERE qa.message_id = q.id ORDER BY qa.created_at LIMIT 1))
            FROM support_messages q
            LEFT JOIN admins qad ON qad.id = q.admin_id
            LEFT JOIN users qu ON qu.id = qad.user_id
           WHERE q.id = m.reply_to_id) AS reply_to
    FROM support_messages m
    LEFT JOIN admins ad ON ad.id = m.admin_id
    LEFT JOIN users au ON au.id = ad.user_id
    LEFT JOIN support_message_attachments a ON a.message_id = m.id
    LEFT JOIN drive_files df ON df.id = a.drive_file_id`

const GROUP = `GROUP BY m.id, au.first_name, au.last_name`

export function attachmentUrl(id: string, thumb = false) {
  return `/api/support/attachments/${id}${thumb ? '?thumb=1' : ''}`
}

function toAttachment(a: any): SupportAttachment {
  return {
    id: a.id,
    kind: a.kind,
    mime: a.mime,
    name: a.name,
    size: Number(a.size ?? 0),
    width: a.width ?? null,
    height: a.height ?? null,
    duration: a.duration != null ? Number(a.duration) : null,
    url: attachmentUrl(a.id),
    thumbUrl: a.thumb ? attachmentUrl(a.id, true) : null,
    transcript: a.transcript ?? null,
  }
}

const LEGACY_SENDER: Record<string, SupportSender> = { user: 'customer' }

const QUOTE_MAX = 140

function toQuoted(q: any, brand?: string): QuotedMessage {
  const sender = (LEGACY_SENDER[q.sender] ?? q.sender) as SupportSender
  const text = String(q.text ?? '').replace(/\s+/g, ' ').trim()
  return {
    id: q.id,
    sender,
    senderName:
      sender === 'admin' ? q.admin ?? (q.origin === 'phone' ? 'WhatsApp app' : 'Support')
        : sender === 'ai' || sender === 'bot' ? (brand ? `${brand} Assistant` : 'Assistant') : null,
    text: text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX - 1)}…` : text,
    kind: q.kind ?? null,
  }
}

function toReactions(r: unknown): SupportMessage['reactions'] {
  const o = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>
  const out: { customer?: string; business?: string } = {}
  if (typeof o.customer === 'string' && o.customer) out.customer = o.customer
  if (typeof o.business === 'string' && o.business) out.business = o.business
  return out.customer || out.business ? out : undefined
}

export function toMessageDto(r: any, brand?: string): SupportMessage {
  const sender = (LEGACY_SENDER[r.sender] ?? r.sender) as SupportSender
  const raw = r.payload
  const payloads: SupportPayload[] = Array.isArray(raw) ? raw : raw ? [raw] : []
  return {
    id: r.id,
    sessionId: r.session_id,
    sender,
    senderName:
      sender === 'admin'
        ? r.admin_display ?? r.admin_name ?? (r.origin === 'phone' ? 'WhatsApp app' : 'Support')
        : sender === 'ai' || sender === 'bot' ? (brand ? `${brand} Assistant` : 'Assistant') : null,
    text: r.deleted_at ? '' : r.message ?? '',
    original: null,
    lang: r.lang ?? null,
    at: new Date(r.created_at).toISOString(),
    status: (r.status ?? 'sent') as MessageStatus,
    channel: (r.channel ?? 'web') as SupportChannel,
    payloads,
    attachments: r.deleted_at ? [] : (Array.isArray(r.attachments) ? r.attachments : []).map(toAttachment),
    editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
    deletedAt: r.deleted_at ? new Date(r.deleted_at).toISOString() : null,
    clientId: r.client_id ?? null,
    error: r.error ?? null,
    origin: r.origin ?? null,
    ...(r.reply_to ? { replyTo: toQuoted(r.reply_to, brand) } : {}),
    ...(toReactions(r.reactions) ? { reactions: toReactions(r.reactions) } : {}),
  }
}

/** Show a message in the viewer's language when a translation exists. */
export function localize(m: SupportMessage, translations: Record<string, string> | null | undefined, viewerLang: string | null): SupportMessage {
  if (!viewerLang || !m.lang || m.lang === viewerLang || !m.text) return m
  const t = translations?.[viewerLang]
  return t ? { ...m, text: t, original: { text: m.text, lang: m.lang } } : m
}

export interface ListedMessage {
  message: SupportMessage
  translations: Record<string, string>
}

/** `after`: newer than that message; `before`: older than it (the newest `limit` of those). Oldest first either way. */
/** `sessionIds`: page across several sessions at once (a WhatsApp contact's thread); `sessionId` is then ignored. */
export async function listMessages(sessionId: string, opts: { after?: string | null; before?: string | null; limit?: number; brand?: string; sessionIds?: string[] } = {}): Promise<ListedMessage[]> {
  const many = !!opts.sessionIds?.length
  const params: unknown[] = [many ? opts.sessionIds : sessionId]
  const inSession = many ? 'session_id = ANY($1::uuid[])' : 'session_id = $1'
  let cursor = ''
  if (opts.after) {
    params.push(opts.after)
    cursor = `AND (m.created_at, m.id) > (SELECT created_at, id FROM support_messages WHERE id = $2)`
  } else if (opts.before) {
    params.push(opts.before)
    cursor = `AND (m.created_at, m.id) < (SELECT created_at, id FROM support_messages WHERE id = $2 AND ${inSession})`
  }
  const limit = Math.min(Math.max(opts.limit ?? 500, 1), 1000)
  const rows = await queryMany(
    `SELECT * FROM (${MESSAGE_SELECT} WHERE m.${inSession} ${cursor} ${GROUP} ORDER BY m.created_at DESC, m.id DESC LIMIT ${limit}) x
      ORDER BY x.created_at, x.id`,
    params
  )
  return rows.map(r => ({ message: toMessageDto(r, opts.brand), translations: r.translations ?? {} }))
}

/** One page of the chat-history contract: the newest `limit` before the cursor, oldest first. */
export async function listMessagePage(sessionId: string, opts: { before: string | null; limit: number; brand?: string }): Promise<{ listed: ListedMessage[]; hasMore: boolean; nextCursor: string | null }> {
  const all = await listMessages(sessionId, { before: opts.before, limit: opts.limit + 1, brand: opts.brand })
  const hasMore = all.length > opts.limit
  const listed = hasMore ? all.slice(all.length - opts.limit) : all
  return { listed, hasMore, nextCursor: hasMore ? listed[0]?.message.id ?? null : null }
}

export async function getMessage(id: string, brand?: string): Promise<ListedMessage | null> {
  const r = await queryOne(`${MESSAGE_SELECT} WHERE m.id = $1 ${GROUP}`, [id])
  return r ? { message: toMessageDto(r, brand), translations: r.translations ?? {} } : null
}

/** The single write path for a support message: row, attachments, session bump, realtime, delivery. */
export async function postMessage(input: PostInput): Promise<SupportMessage> {
  const s = input.session
  const channel = input.channel ?? s.channel
  const row = await queryOne<{ id: string; inserted: boolean }>(
    `INSERT INTO support_messages
       (session_id, sender, message, admin_id, channel, client_id, payload, lang, translations, status, provider, provider_sid,
        reply_context_id, entity_type, entity_id, email_message_id, origin, created_at, reply_to_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, COALESCE($18::timestamptz, now()),
             (SELECT id FROM support_messages WHERE id = $19::uuid AND session_id = $1))
     ON CONFLICT (session_id, client_id) WHERE client_id IS NOT NULL DO UPDATE SET client_id = EXCLUDED.client_id
     RETURNING id, (xmax = 0) AS inserted`,
    [
      s.id,
      input.sender,
      input.text ?? '',
      input.adminId ?? null,
      channel,
      input.clientId ?? null,
      input.payloads?.length ? JSON.stringify(input.payloads) : null,
      input.lang ?? null,
      JSON.stringify(input.translations ?? {}),
      input.status ?? 'sent',
      input.provider ?? null,
      input.providerSid ?? null,
      input.replyContextId ?? null,
      input.entityType ?? null,
      input.entityId ?? null,
      input.emailMessageId ?? null,
      input.origin ?? null,
      input.createdAt ?? null,
      input.replyToId ?? null,
    ]
  )
  if (!row) throw new Error('support message insert failed')

  if (row.inserted) {
    for (const a of input.attachments ?? []) {
      await query(
        `INSERT INTO support_message_attachments (message_id, drive_file_id, kind, mime_type, name, size_bytes, width, height, duration_seconds)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [row.id, a.driveFileId, a.kind, a.mime, a.name.slice(0, 255), a.size, a.width ?? null, a.height ?? null, a.duration ?? null]
      )
    }
    const fromCustomer = input.sender === 'customer'
    if (!input.quiet) await query(
      `UPDATE support_sessions SET last_message_at = now()
         ${fromCustomer && channel === 'whatsapp' ? `, wa_window_expires_at = now() + interval '24 hours'` : ''}
         ${fromCustomer && channel !== 'whatsapp' && channel !== 'email' ? `, customer_last_seen_at = now()` : ''}
       WHERE id = $1`,
      [s.id]
    )
  }

  const listed = await getMessage(row.id)
  if (!listed) throw new Error('support message vanished')
  if (row.inserted && !input.quiet && channel === 'whatsapp' && s.wa_provider === 'meta' && input.origin !== 'history') {
    // AI answer timer: a customer message arms it, a staff or AI message cancels it. Never blocks the message.
    try {
      const { onWaMessagePosted } = await import('@/lib/whatsapp/timers')
      await onWaMessagePosted(s, input.sender)
    } catch (err) {
      console.error('[support] ai timer hook failed', err instanceof Error ? err.message : err)
    }
  }
  if (row.inserted && !input.quiet) {
    await publishSupportEvent({ kind: 'message', sessionId: s.id, message: listed.message, translations: listed.translations })
    if (!input.inbound && input.sender !== 'customer') {
      const { deliverOutbound } = await import('./delivery')
      await deliverOutbound(s, listed.message, listed.translations).catch(err => console.error('[support] delivery failed', err))
    }
  }
  return listed.message
}

const RANK: Record<string, number> = { sending: 0, failed: 0, sent: 1, delivered: 2, read: 3 }

/** Provider/status update for one message; never moves a tick backwards. */
export async function setMessageStatus(id: string, status: MessageStatus, error?: string | null): Promise<void> {
  const r = await queryOne<{ session_id: string; status: string; delivered_at: string | null; read_at: string | null }>(
    `UPDATE support_messages
        SET status = CASE WHEN $2 = 'failed' OR
                          (CASE status WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END) <
                          (CASE $2 WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END)
                     THEN $2 ELSE status END,
            delivered_at = CASE WHEN $2 IN ('delivered','read') THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
            read_at = CASE WHEN $2 = 'read' THEN COALESCE(read_at, now()) ELSE read_at END,
            error = CASE WHEN $2 = 'failed' THEN $3 ELSE error END
      WHERE id = $1
      RETURNING session_id, status, delivered_at, read_at`,
    [id, status, error ?? null]
  )
  if (r) {
    await publishSupportEvent({
      kind: 'message_update',
      sessionId: r.session_id,
      id,
      status: r.status as MessageStatus,
      deliveredAt: r.delivered_at ? new Date(r.delivered_at).toISOString() : null,
      readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
      error: status === 'failed' ? error ?? null : undefined,
    })
  }
}

const PART_RANK = `(CASE status WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END)`
const PART_RANK_NEW = `(CASE $2 WHEN 'read' THEN 3 WHEN 'delivered' THEN 2 WHEN 'sent' THEN 1 ELSE 0 END)`

/** Status callbacks from WhatsApp providers, matched on the provider message id: a part of a multi-message reply
 *  moves that part, and the message shows the least advanced part ('failed' wins); else the message's own sid. */
export async function setStatusByProviderSid(sid: string, status: MessageStatus, error?: string | null): Promise<boolean> {
  const part = await queryOne<{ message_id: string }>(
    `UPDATE support_message_parts
        SET status = CASE WHEN $2 = 'failed' OR ${PART_RANK} < ${PART_RANK_NEW} THEN $2 ELSE status END,
            error = CASE WHEN $2 = 'failed' THEN $3 ELSE error END
      WHERE provider_sid = $1
      RETURNING message_id`,
    [sid, status, error ?? null]
  )
  if (part) {
    // A part that never went out left the message failed; a later part's ticks must not hide that.
    const own = await queryOne<{ status: string }>(`SELECT status FROM support_messages WHERE id = $1`, [part.message_id])
    if (own?.status === 'failed' && status !== 'failed') return true
    const parts = await queryMany<{ status: string; error: string | null }>(`SELECT status, error FROM support_message_parts WHERE message_id = $1`, [part.message_id])
    const failed = parts.find(p => p.status === 'failed')
    if (failed) {
      await setMessageStatus(part.message_id, 'failed', failed.error)
      return true
    }
    const least = parts.reduce((a, p) => ((RANK[p.status] ?? 0) < (RANK[a] ?? 0) ? p.status : a), 'read')
    await setMessageStatus(part.message_id, least as MessageStatus)
    return true
  }
  const r = await queryOne<{ id: string }>(`SELECT id FROM support_messages WHERE provider_sid = $1`, [sid])
  if (!r) return false
  await setMessageStatus(r.id, status, error)
  return true
}

/** The message a provider id belongs to: its own sid first, then a later part of a multi-message reply. */
export async function messageIdByProviderSid(sid: string): Promise<{ id: string; sessionId: string } | null> {
  const r =
    (await queryOne<{ id: string; session_id: string }>(`SELECT id, session_id FROM support_messages WHERE provider_sid = $1`, [sid])) ??
    (await queryOne<{ id: string; session_id: string }>(
      `SELECT m.id, m.session_id FROM support_message_parts p JOIN support_messages m ON m.id = p.message_id WHERE p.provider_sid = $1`,
      [sid]
    ))
  return r ? { id: r.id, sessionId: r.session_id } : null
}

/** The customer edited a WhatsApp message: new text, the first text kept as original_text, translations dropped. */
export async function editMessageByProviderSid(sid: string, text: string, at?: string | null): Promise<SupportMessage | null> {
  const hit = await messageIdByProviderSid(sid)
  if (!hit) return null
  const r = await queryOne<{ id: string }>(
    `UPDATE support_messages
        SET original_text = COALESCE(original_text, message), message = $2, edited_at = COALESCE($3::timestamptz, now()), translations = '{}'::jsonb
      WHERE id = $1 AND deleted_at IS NULL
      RETURNING id`,
    [hit.id, text, at ?? null]
  )
  if (!r) return null
  const listed = await getMessage(r.id)
  if (!listed) return null
  await publishSupportEvent({ kind: 'message_update', sessionId: hit.sessionId, id: r.id, text: listed.message.text, editedAt: listed.message.editedAt ?? null })
  return listed.message
}

/** The customer deleted a WhatsApp message for everyone: the text is blanked (original_text stays server-side). */
export async function revokeMessageByProviderSid(sid: string, at?: string | null): Promise<SupportMessage | null> {
  const hit = await messageIdByProviderSid(sid)
  if (!hit) return null
  const r = await queryOne<{ id: string }>(
    `UPDATE support_messages
        SET original_text = COALESCE(original_text, message), message = '', deleted_at = COALESCE(deleted_at, COALESCE($2::timestamptz, now())), translations = '{}'::jsonb
      WHERE id = $1
      RETURNING id`,
    [hit.id, at ?? null]
  )
  if (!r) return null
  const listed = await getMessage(r.id)
  if (!listed) return null
  await publishSupportEvent({ kind: 'message_update', sessionId: hit.sessionId, id: r.id, text: '', deletedAt: listed.message.deletedAt ?? null })
  return listed.message
}

/**
 * Receipts from a chat client: `side` read (or received) everything the other side sent up to and
 * including `upTo`. Ticks only move forward.
 */
export async function markReceipts(sessionId: string, side: 'customer' | 'admin', state: 'delivered' | 'read', upTo: string): Promise<number> {
  const others = side === 'customer' ? `m.sender <> 'customer'` : `m.sender = 'customer'`
  const rows = await queryMany<{ id: string }>(
    `UPDATE support_messages m
        SET delivered_at = COALESCE(m.delivered_at, now()),
            read_at = CASE WHEN $3 = 'read' THEN COALESCE(m.read_at, now()) ELSE m.read_at END,
            status = CASE WHEN m.status = 'failed' THEN m.status WHEN $3 = 'read' THEN 'read'
                          WHEN m.status = 'read' THEN 'read' ELSE 'delivered' END
      WHERE m.session_id = $1 AND ${others} AND m.channel <> 'whatsapp'
        AND (m.created_at, m.id) <= (SELECT created_at, id FROM support_messages WHERE id = $2 AND session_id = $1)
        AND (CASE WHEN $3 = 'read' THEN m.read_at IS NULL ELSE m.delivered_at IS NULL END)
      RETURNING m.id`,
    [sessionId, upTo, state]
  )
  if (rows.length) {
    await publishSupportEvent({ kind: 'receipts', sessionId, side, state, upTo, at: new Date().toISOString() })
  }
  return rows.length
}

/** Persist translations computed for a message (merged, never overwritten wholesale). */
export async function saveTranslations(id: string, sessionId: string, add: Record<string, string>): Promise<void> {
  if (!Object.keys(add).length) return
  await query(`UPDATE support_messages SET translations = translations || $2::jsonb WHERE id = $1`, [id, JSON.stringify(add)])
  await publishSupportEvent({ kind: 'translation', sessionId, id, translations: add })
}

export async function setMessagePayloads(id: string, sessionId: string, payloads: SupportPayload[]): Promise<void> {
  await query(`UPDATE support_messages SET payload = $2 WHERE id = $1`, [id, JSON.stringify(payloads)])
  await publishSupportEvent({ kind: 'message_update', sessionId, id, payloads })
}

/** One side's reaction on a message ('' removes it); the other side's stays. Publishes the new set. */
export async function setReactions(id: string, side: 'customer' | 'business', emoji: string): Promise<{ sessionId: string; reactions: { customer?: string; business?: string } } | null> {
  const r = await queryOne<{ session_id: string; reactions: unknown }>(
    `UPDATE support_messages
        SET reactions = CASE WHEN $3 = '' THEN reactions - $2::text ELSE reactions || jsonb_build_object($2::text, $3::text) END
      WHERE id = $1
      RETURNING session_id, reactions`,
    [id, side, emoji.trim()]
  )
  if (!r) return null
  const reactions = toReactions(r.reactions) ?? {}
  await publishSupportEvent({ kind: 'message_update', sessionId: r.session_id, id, reactions })
  return { sessionId: r.session_id, reactions }
}

export { RANK as STATUS_RANK }
