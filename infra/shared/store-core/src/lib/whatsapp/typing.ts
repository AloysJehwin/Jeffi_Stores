import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { sendWhatsAppTyping } from '@/lib/shared/whatsapp'
import { chatAudience } from './scope'
import { isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import type { SessionRow } from '@/lib/support/sessions'

/** "typing…" on the customer's newest Meta message while the agent types. Best effort: never throws. */
export async function sendTyping(session: SessionRow): Promise<boolean> {
  if (!isWhatsAppChat(session) || session.wa_provider !== 'meta' || !windowOf(session).open) return false
  try {
    const row = await queryOne<{ provider_sid: string }>(
      `SELECT provider_sid FROM support_messages
        WHERE session_id = $1 AND sender = 'customer' AND provider_sid LIKE 'wamid.%'
        ORDER BY created_at DESC LIMIT 1`,
      [session.id]
    )
    if (!row?.provider_sid) return false
    return await sendWhatsAppTyping(row.provider_sid, chatAudience(session))
  } catch (err) {
    console.error('[whatsapp] typing', err)
    return false
  }
}
