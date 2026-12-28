import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import type { SupportChannel } from '../types'
import { MAX_MEDIA, mediaKind, type ReportMedia, type ReportSource, type SaidItem } from './types'

// What people wrote and sent lately in both inboxes (owner conversations and Team WhatsApp): for suggestions, and for
// what a report carries.

const pool = () => controlPlanePool()
type Row = Record<string, any>
const iso = (v: unknown): string | null => (v == null ? null : new Date(v as string).toISOString())

/** SaidItem plus the person key the inbox groups by: one person counts once. */
export interface Said extends SaidItem {
  person: string
}

const toSaid = (x: Row): Said => ({
  source: x.source as ReportSource,
  conversationId: String(x.conversation_id),
  person: String(x.person || x.conversation_id),
  name: x.name ?? null,
  store: x.store ?? null,
  channel: x.channel as SupportChannel,
  text: String(x.body ?? ''),
  at: iso(x.created_at)!,
})

/** The latest message of each conversation in both inboxes over the last `hours`: owners and Team WhatsApp. */
export async function recentMessages(hours: number): Promise<Said[]> {
  const r = await pool().query(
    `(SELECT DISTINCT ON (m.conversation_id) 'owner' AS source, m.conversation_id, m.body, m.channel, m.created_at,
             COALESCE(c.owner_id::text, NULLIF(right(regexp_replace(COALESCE(c.contact_phone, ''), '\\D', '', 'g'), 10), ''), lower(c.contact_email)) AS person,
             COALESCE(o.name, c.contact_name) AS name, t.display_name AS store
        FROM owner_support_messages m
        JOIN owner_support_conversations c ON c.id = m.conversation_id
        LEFT JOIN owners o ON o.id = c.owner_id
        LEFT JOIN tenants t ON t.id = c.tenant_id
       WHERE m.sender = 'owner' AND m.kind = 'message' AND m.created_at > now() - make_interval(hours => $1)
       ORDER BY m.conversation_id, m.created_at DESC
       LIMIT 400)
     UNION ALL
     (SELECT DISTINCT ON (m.conversation_id) 'team' AS source, m.conversation_id, m.body, 'whatsapp' AS channel, m.created_at,
             right(regexp_replace(c.phone, '\\D', '', 'g'), 10) AS person,
             COALESCE(c.contact_name, oc.owner_name) AS name, oc.business_name AS store
        FROM team_wa_messages m
        JOIN team_wa_conversations c ON c.id = m.conversation_id
        LEFT JOIN outreach_contacts oc ON oc.id = c.contact_id
       WHERE m.direction = 'in' AND m.kind = 'text' AND m.body IS NOT NULL AND m.created_at > now() - make_interval(hours => $1)
       ORDER BY m.conversation_id, m.created_at DESC
       LIMIT 400)`,
    [hours]
  )
  return r.rows.map(toSaid)
}

/** What a person last wrote, across their owner conversations and Team WhatsApp chats. */
export async function lastWords(ownerIds: string[], teamIds: string[]): Promise<Said | null> {
  const [o, t] = await Promise.all([
    ownerIds.length
      ? pool().query(
          `SELECT 'owner' AS source, conversation_id, body, channel, created_at FROM owner_support_messages
            WHERE conversation_id = ANY($1::uuid[]) AND sender = 'owner' AND kind = 'message' ORDER BY created_at DESC LIMIT 1`,
          [ownerIds]
        )
      : null,
    teamIds.length
      ? pool().query(
          `SELECT 'team' AS source, conversation_id, body, 'whatsapp' AS channel, created_at FROM team_wa_messages
            WHERE conversation_id = ANY($1::uuid[]) AND direction = 'in' AND body IS NOT NULL ORDER BY created_at DESC LIMIT 1`,
          [teamIds]
        )
      : null,
  ])
  const rows = [o?.rows[0], t?.rows[0]].filter(Boolean) as Row[]
  if (!rows.length) return null
  rows.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
  return toSaid(rows[0])
}

const ownerMedia = (x: Row): ReportMedia[] =>
  (Array.isArray(x.attachments) ? x.attachments : []).map((a: Row) => ({
    kind: mediaKind(a?.mime) ?? 'document',
    mime: a?.mime ?? null,
    name: a?.name ?? null,
    size: Number(a?.size) || null,
    source: 'owner' as const,
    conversationId: String(x.conversation_id),
    messageId: null,
  }))
const teamMedia = (x: Row): ReportMedia[] => {
  const m = x.media && typeof x.media === 'object' ? (x.media as Row) : null
  if (!m?.ref) return []
  return [{ kind: mediaKind(m.mime) ?? 'document', mime: m.mime ?? null, name: m.name ?? null, size: Number(m.size) || null, source: 'team', conversationId: String(x.conversation_id), messageId: String(x.id) }]
}

/**
 * The files a person sent in the day before their latest message, in both inboxes, newest first: Team WhatsApp media
 * by reference, Help chat and email attachments by name (only that is kept).
 */
export async function recentMedia(ownerIds: string[], teamIds: string[]): Promise<ReportMedia[]> {
  const window = (table: string, mine: string) =>
    `created_at > (SELECT max(created_at) FROM ${table} WHERE conversation_id = ANY($1::uuid[]) AND ${mine}) - interval '24 hours'`
  const [o, t] = await Promise.all([
    ownerIds.length
      ? pool().query(
          `SELECT id, conversation_id, attachments, created_at FROM owner_support_messages
            WHERE conversation_id = ANY($1::uuid[]) AND sender = 'owner' AND jsonb_typeof(attachments) = 'array' AND attachments <> '[]'::jsonb
              AND ${window('owner_support_messages', "sender = 'owner'")}
            ORDER BY created_at DESC LIMIT ${MAX_MEDIA}`,
          [ownerIds]
        )
      : null,
    teamIds.length
      ? pool().query(
          `SELECT id, conversation_id, media, created_at FROM team_wa_messages
            WHERE conversation_id = ANY($1::uuid[]) AND direction = 'in' AND media IS NOT NULL
              AND ${window('team_wa_messages', "direction = 'in'")}
            ORDER BY created_at DESC LIMIT ${MAX_MEDIA}`,
          [teamIds]
        )
      : null,
  ])
  const rows = [...(o?.rows ?? []).map(x => ({ at: new Date(x.created_at).getTime(), media: ownerMedia(x) })), ...(t?.rows ?? []).map(x => ({ at: new Date(x.created_at).getTime(), media: teamMedia(x) }))]
  return rows
    .sort((a, b) => b.at - a.at)
    .flatMap(r => r.media)
    .slice(0, MAX_MEDIA)
}
