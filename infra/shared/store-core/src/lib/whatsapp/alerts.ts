import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import type { SessionRow } from '@/lib/support/sessions'
import type { SupportMessage } from '@/lib/support/types'
import { chatName } from './reminders'
import { waChatHref } from './scope'

// Bell alert per inbound WhatsApp message. One unread row per chat and recipient, but each message replaces it with a
// fresh row so the bell toasts every time (createAdminNotification would dedup and stay silent).

const KIND_LABEL: Record<string, string> = { image: 'Photo', video: 'Video', audio: 'Voice message', pdf: 'Document', doc: 'Document', other: 'Document' }

/** A short line for the bell: the text, else what the message carries. */
export function alertPreview(m: Pick<SupportMessage, 'text' | 'attachments' | 'payloads'>): string {
  const text = (m.text ?? '').replace(/\s+/g, ' ').trim()
  if (text) return text.length > 100 ? `${text.slice(0, 99)}…` : text
  const kind = m.attachments?.[0]?.kind
  if (kind) return KIND_LABEL[kind] ?? 'Attachment'
  const p = m.payloads?.[0]?.type
  if (p === 'cart') return 'Cart'
  if (p === 'location') return 'Location'
  if (p === 'contacts') return 'Contact'
  if (p === 'product_ref') return 'Product'
  return 'New message'
}

export async function alertStaffOfWaMessage(session: SessionRow, message: SupportMessage): Promise<void> {
  const recipient = session.assigned_admin_id ?? null
  const [name, unread] = await Promise.all([
    chatName(session.id),
    queryOne<{ n: string }>(`SELECT count(*)::text AS n FROM support_messages WHERE session_id = $1 AND sender = 'customer' AND read_at IS NULL`, [session.id]).catch(() => null),
  ])
  const n = Math.max(1, Number(unread?.n ?? 1))
  await query(
    `UPDATE admin_notifications SET is_read = true
      WHERE type = 'whatsapp_message' AND entity_type = 'support_session' AND entity_id = $1 AND is_read = false
        AND recipient_admin_id IS NOT DISTINCT FROM $2::uuid`,
    [session.id, recipient]
  )
  await query(
    `INSERT INTO admin_notifications (type, category, title, message, link, entity_type, entity_id, severity, scope, recipient_admin_id)
     VALUES ('whatsapp_message', 'support', $1, $2, $3, 'support_session', $4, 'info', 'whatsapp:read', $5)`,
    [n > 1 ? `${name}: ${n} new messages` : name, alertPreview(message), waChatHref(session.id), session.id, recipient]
  )
}

/** The chat was read: its bell alerts go away. */
export async function clearWaAlerts(sessionId: string): Promise<void> {
  await query(`UPDATE admin_notifications SET is_read = true WHERE type = 'whatsapp_message' AND entity_type = 'support_session' AND entity_id = $1 AND is_read = false`, [sessionId])
}
