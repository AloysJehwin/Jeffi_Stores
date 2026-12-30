import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { markWhatsAppRead } from '@/lib/shared/whatsapp'
import { chatAudience } from './scope'
import { listMessages, markReceipts, type ListedMessage } from '@/lib/support/messages'
import { emitSession, type SessionRow } from '@/lib/support/sessions'
import { detectLang } from '@/lib/support/translate'
import type { SupportMessage } from '@/lib/support/types'
import { clearWaAlerts } from './alerts'
import { contactSessionIds, threadSessionIds } from './thread'

// Message paging and read marks for the WhatsApp page.

export const PAGE_SIZE = 50
const MAX_PAGE = 100

/**
 * One page of the conversation, oldest first: the newest `limit` messages, or the `limit` before `before`. The thread
 * spans every session of the contact. Text stays as written; `translation` carries the cached one into `lang`.
 */
export async function listChatMessages(sessionId: string, opts: { before?: string | null; limit?: number; lang: string; brand?: string }): Promise<{ messages: SupportMessage[]; hasMore: boolean; nextCursor: string | null }> {
  const limit = Math.min(Math.max(opts.limit ?? PAGE_SIZE, 1), MAX_PAGE)
  const ids = await threadSessionIds(sessionId)
  // One query either way: the newest `limit + 1` (before the cursor, if any); the extra one only says there is more.
  let listed: ListedMessage[] = await listMessages(sessionId, { before: opts.before ?? null, limit: limit + 1, brand: opts.brand, ...(ids.length > 1 ? { sessionIds: ids } : {}) })
  const hasMore = listed.length > limit
  if (hasMore) listed = listed.slice(listed.length - limit)
  const messages = listed.map(({ message: m, translations }) => {
    const t = m.text ? translations[opts.lang] : undefined
    return { ...m, lang: m.lang ?? (m.text ? detectLang(m.text) : null), translation: t ? { text: t, lang: opts.lang } : null }
  })
  return { messages, hasMore, nextCursor: hasMore ? messages[0]?.id ?? null : null }
}

/** The message belongs to the chat's thread (a reply can only quote its own thread). */
export async function messageInChat(sessionId: string, messageId: string): Promise<boolean> {
  const ids = await threadSessionIds(sessionId)
  return !!(await queryOne(`SELECT 1 AS ok FROM support_messages WHERE id = $1 AND session_id = ANY($2::uuid[])`, [messageId, ids]).catch(() => null))
}

/**
 * The agent opened the chat: every customer message of the thread is read, the "marked unread" flag and the bell
 * alerts clear. The newest message with a provider id gets a read receipt on WhatsApp (blue ticks for everything above
 * it). Returns how many messages were newly marked.
 */
export async function markChatRead(session: SessionRow): Promise<number> {
  const ids = await contactSessionIds(session)
  const flagged = await queryMany<{ id: string }>(`UPDATE support_sessions SET marked_unread_at = NULL WHERE id = ANY($1::uuid[]) AND marked_unread_at IS NOT NULL RETURNING id`, [ids]).catch(() => [])
  await clearWaAlerts(session.id).catch(() => {})
  const newest = await queryMany<{ id: string; session_id: string }>(
    `SELECT DISTINCT ON (session_id) id, session_id FROM support_messages WHERE session_id = ANY($1::uuid[]) AND sender = 'customer' ORDER BY session_id, created_at DESC, id DESC`,
    [ids]
  )
  if (!newest.length) {
    if (flagged.length) void emitSession(session.id)
    return 0
  }
  let other = 0
  for (const n of newest) other += await markReceipts(n.session_id, 'admin', 'read', n.id)
  const rows = await queryMany<{ provider_sid: string | null; created_at: string }>(
    `UPDATE support_messages SET read_at = COALESCE(read_at, now()), status = 'read'
      WHERE session_id = ANY($1::uuid[]) AND sender = 'customer' AND channel = 'whatsapp' AND read_at IS NULL
      RETURNING provider_sid, created_at`,
    [ids]
  ).catch(() => [])
  const sid = rows.filter(r => r.provider_sid).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0]?.provider_sid
  if (sid) await markWhatsAppRead(sid, chatAudience(session)).catch(() => {})
  if (rows.length || flagged.length) void emitSession(session.id)
  return other + rows.length
}
