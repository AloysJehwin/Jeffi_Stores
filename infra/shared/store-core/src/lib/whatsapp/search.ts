import 'server-only'
import { queryMany } from '@/lib/shared/db'
import type { SessionRow } from '@/lib/support/sessions'
import type { MessageHit, SupportSender } from '@/lib/support/types'
import { contactSessionIds, sameContactSql } from './thread'

// Text search over WhatsApp messages: inside one contact's thread, and the newest hit per chat for the list.

export const MAX_HITS = 50
const SNIPPET = 80

export const likePattern = (q: string) => `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`

/** About 80 characters of `text` around the first match of `q`, with ellipses where it was cut. */
export function snippetAround(text: string, q: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= SNIPPET) return flat
  const at = Math.max(flat.toLowerCase().indexOf(q.trim().toLowerCase()), 0)
  const start = Math.max(Math.min(at - Math.floor((SNIPPET - q.trim().length) / 2), flat.length - SNIPPET), 0)
  const end = Math.min(start + SNIPPET, flat.length)
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`
}

interface HitRow {
  id: string
  session_id: string
  sender: string
  message: string
  created_at: string
  chat_id?: string
}

const toHit = (r: HitRow, q: string): MessageHit => ({
  messageId: r.id,
  sessionId: r.session_id,
  sender: (r.sender === 'user' ? 'customer' : r.sender) as SupportSender,
  snippet: snippetAround(r.message, q),
  at: new Date(r.created_at).toISOString(),
})

/** Newest matches first, across every session of the contact; deleted messages never match. */
export async function searchChatMessages(session: Pick<SessionRow, 'id' | 'user_id' | 'contact_phone'>, q: string): Promise<MessageHit[]> {
  const ids = await contactSessionIds(session)
  const rows = await queryMany<HitRow>(
    `SELECT id, session_id, sender, message, created_at FROM support_messages
      WHERE session_id = ANY($1::uuid[]) AND deleted_at IS NULL AND message ILIKE $2
      ORDER BY created_at DESC, id DESC LIMIT ${MAX_HITS}`,
    [ids, likePattern(q)]
  )
  return rows.map(r => toHit(r, q))
}

/** The newest matching message of each listed chat (its contact's whole thread), keyed by chat id. */
export async function newestHits(chatIds: string[], q: string): Promise<Map<string, MessageHit>> {
  const out = new Map<string, MessageHit>()
  if (!chatIds.length || !q.trim()) return out
  const rows = await queryMany<HitRow>(
    `SELECT DISTINCT ON (c.id) c.id AS chat_id, sm.id, sm.session_id, sm.sender, sm.message, sm.created_at
       FROM support_sessions c
       JOIN support_sessions ss ON ss.channel = 'whatsapp' AND ss.wa_provider = 'meta' AND ${sameContactSql('c', 'ss')}
       JOIN support_messages sm ON sm.session_id = ss.id
      WHERE c.id = ANY($1::uuid[]) AND sm.deleted_at IS NULL AND sm.message ILIKE $2
      ORDER BY c.id, sm.created_at DESC, sm.id DESC`,
    [chatIds, likePattern(q)]
  )
  for (const r of rows) if (r.chat_id) out.set(r.chat_id, toHit(r, q))
  return out
}
