import 'server-only'
import { queryOne } from '@/lib/shared/db'
import type { SessionRow } from '@/lib/support/sessions'
import type { SupportMessage } from '@/lib/support/types'
import type { InboxSettings } from '@/lib/support/inbox-types'
import { getInboxSettings, withinHours } from '@/lib/support/inbox-settings'
import { postMessage } from '@/lib/support/messages'

// WhatsApp Business greeting and away messages, sent as the bot on the customer's 24 h window (so the normal delivery
// relays them through sendWhatsAppDirect: Site Controls and the wallet gate apply).

const DAY_MS = 24 * 3600_000
const HOUR_MS = 3600_000

/** First message from this contact, or the one before it is older than idleDays. */
export function shouldGreet(g: InboxSettings['greeting'], previousAt: string | Date | null, now = new Date()): boolean {
  if (!g?.enabled || !g.text?.trim()) return false
  if (!previousAt) return true
  const idle = Math.max(0, Number(g.idleDays) || 0)
  return now.getTime() - new Date(previousAt).getTime() > idle * DAY_MS
}

/** Enabled, hours set, now outside them (IST), and not already sent within the cooldown. */
export function shouldSendAway(a: InboxSettings['away'], hours: InboxSettings['hours'], sentAt: string | Date | null, now = new Date()): boolean {
  if (!a?.enabled || !a.text?.trim() || !hours) return false
  if (withinHours(hours, now)) return false
  if (!sentAt) return true
  return now.getTime() - new Date(sentAt).getTime() >= Math.max(0, Number(a.cooldownHours) || 0) * HOUR_MS
}

const send = (session: SessionRow, text: string) => postMessage({ session, sender: 'bot', text, channel: 'whatsapp' })

/** After a customer's message on a meta chat. Never call for echoes or history imports. */
export async function sendAutoMessages(session: SessionRow, message: SupportMessage): Promise<void> {
  const settings = await getInboxSettings()
  const greet = settings.greeting
  const away = settings.away
  if (!greet?.enabled && !away?.enabled) return
  if (greet?.enabled) {
    const prev = await queryOne<{ created_at: string }>(`SELECT created_at FROM support_messages WHERE session_id = $1 AND id <> $2 ORDER BY created_at DESC LIMIT 1`, [session.id, message.id])
    if (shouldGreet(greet, prev?.created_at ?? null)) await send(session, greet.text.trim())
  }
  if (away?.enabled && shouldSendAway(away, settings.hours, null)) {
    // Claim the cooldown in SQL so two webhook deliveries never both answer.
    const claimed = await queryOne<{ id: string }>(
      `UPDATE support_sessions SET wa_away_sent_at = now()
        WHERE id = $1 AND (wa_away_sent_at IS NULL OR wa_away_sent_at <= now() - $2::numeric * interval '1 hour') RETURNING id`,
      [session.id, Math.max(0, Number(away.cooldownHours) || 0)]
    )
    if (claimed) await send(session, away.text.trim())
  }
}
