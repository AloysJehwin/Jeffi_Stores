import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { phone10 } from '@/lib/orders/by-phone'
import type { SessionRow } from '@/lib/support/sessions'

// One thread per contact: a customer can have several meta WhatsApp sessions (one per reopen cycle); the page shows them as one.

/** Every meta WhatsApp session of the same customer (same account, or same last 10 digits), oldest first, always including `session`. */
export async function contactSessionIds(session: Pick<SessionRow, 'id' | 'user_id' | 'contact_phone'>): Promise<string[]> {
  const p10 = phone10(session.contact_phone)
  if (!session.user_id && p10.length < 10) return [session.id]
  const rows = await queryMany<{ id: string }>(
    `SELECT id FROM support_sessions
      WHERE channel = 'whatsapp' AND wa_provider = 'meta'
        AND (id = $1 OR ($2::uuid IS NOT NULL AND user_id = $2::uuid)
             OR ($3 <> '' AND right(regexp_replace(contact_phone, '\\D', '', 'g'), 10) = $3))
      ORDER BY created_at, id`,
    [session.id, session.user_id ?? null, p10.length >= 10 ? p10 : '']
  )
  const ids = rows.map(r => r.id)
  return ids.includes(session.id) ? ids : [...ids, session.id]
}

const DIGITS10 = (alias: string) => `right(regexp_replace(${alias}.contact_phone, '\\D', '', 'g'), 10)`

/** SQL: session `b` belongs to the same customer as session `a` (both meta WhatsApp sessions; aliases are trusted literals). */
export const sameContactSql = (a: string, b: string) =>
  `(${b}.id = ${a}.id OR (${a}.user_id IS NOT NULL AND ${b}.user_id = ${a}.user_id)
    OR (${a}.contact_phone IS NOT NULL AND length(${DIGITS10(a)}) = 10 AND ${DIGITS10(b)} = ${DIGITS10(a)}))`

/** The thread's session ids from any one of them (for callers that only hold an id). */
export async function threadSessionIds(sessionId: string): Promise<string[]> {
  const row = await queryOne<Pick<SessionRow, 'id' | 'user_id' | 'contact_phone'>>(`SELECT id, user_id, contact_phone FROM support_sessions WHERE id = $1`, [sessionId])
  return row ? contactSessionIds(row) : [sessionId]
}
