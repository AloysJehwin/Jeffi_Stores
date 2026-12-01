import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { markWhatsAppRead } from '@/lib/shared/whatsapp'
import { listMessages, localize, markReceipts, type ListedMessage } from '@/lib/support/messages'
import { emitSession, type SessionRow } from '@/lib/support/sessions'
import { ensureTranslations } from '@/lib/support/translate'
import type { SupportMessage } from '@/lib/support/types'

// Message paging and read marks for the WhatsApp page.

export const PAGE_SIZE = 50
const MAX_PAGE = 100

/**
 * One page of the conversation, oldest first: the newest `limit` messages, or the `limit` before `before`.
 * Translations missing for the agent's language are fetched briefly (late ones arrive on the stream).
 */
export async function listChatMessages(sessionId: string, opts: { before?: string | null; limit?: number; lang: string; brand?: string }): Promise<{ messages: SupportMessage[]; hasMore: boolean }> {
  const limit = Math.min(Math.max(opts.limit ?? PAGE_SIZE, 1), MAX_PAGE)
  const pending = ensureTranslations(sessionId, opts.lang, 40).catch(() => 0)
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([pending, new Promise(r => (timer = setTimeout(r, 6000)))])
  clearTimeout(timer)

  // One query either way: the newest `limit + 1` (before the cursor, if any); the extra one only says there is more.
  let listed: ListedMessage[] = await listMessages(sessionId, { before: opts.before ?? null, limit: limit + 1, brand: opts.brand })
  const hasMore = listed.length > limit
  if (hasMore) listed = listed.slice(listed.length - limit)
  return { messages: listed.map(l => localize(l.message, l.translations, opts.lang)), hasMore }
}

/** The message belongs to the chat (a reply can only quote its own thread). */
export async function messageInChat(sessionId: string, messageId: string): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 AS ok FROM support_messages WHERE id = $1 AND session_id = $2`, [messageId, sessionId]).catch(() => null))
}

/**
 * The agent opened the chat: every customer message is read. The newest one with a provider id gets a read receipt on
 * WhatsApp (blue ticks for everything above it). Returns how many messages were newly marked.
 */
export async function markChatRead(session: SessionRow): Promise<number> {
  const newest = await queryOne<{ id: string }>(`SELECT id FROM support_messages WHERE session_id = $1 AND sender = 'customer' ORDER BY created_at DESC, id DESC LIMIT 1`, [session.id])
  if (!newest) return 0
  const other = await markReceipts(session.id, 'admin', 'read', newest.id)
  const rows = await queryMany<{ provider_sid: string | null; created_at: string }>(
    `UPDATE support_messages SET read_at = COALESCE(read_at, now()), status = 'read'
      WHERE session_id = $1 AND sender = 'customer' AND channel = 'whatsapp' AND read_at IS NULL
      RETURNING provider_sid, created_at`,
    [session.id]
  ).catch(() => [])
  const sid = rows.filter(r => r.provider_sid).sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))[0]?.provider_sid
  if (sid) await markWhatsAppRead(sid, session.wa_audience ?? 'customer').catch(() => {})
  if (rows.length) void emitSession(session.id)
  return other + rows.length
}
