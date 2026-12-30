import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { getWhatsAppProvider } from '@/lib/shared/messaging'
import { chatAudience } from '@/lib/whatsapp/scope'
import { normalizeWhatsAppPhone } from '@/lib/shared/whatsapp'
import { getSessionRow } from './sessions'
import { customerPhone } from './whatsapp'
import { getMessage, setReactions } from './messages'
import type { SupportMessage } from './types'

// The business reacts to a customer's (or its own) WhatsApp message with an emoji; '' removes it. WhatsApp allows
// reactions on messages up to 30 days old, inside or outside the 24h window.

const MAX_AGE_MS = 30 * 24 * 3600_000

export class ReactionError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message)
  }
}

export async function reactToMessage(sessionId: string, messageId: string, emoji: string, _actor: { adminId: string; name: string }): Promise<SupportMessage> {
  const session = await getSessionRow(sessionId)
  if (!session) throw new ReactionError('Chat not found', 404)
  if (session.channel !== 'whatsapp') throw new ReactionError('Only WhatsApp messages can be reacted to', 409)
  const msg = await queryOne<{ provider_sid: string | null; created_at: string }>(
    `SELECT provider_sid, created_at FROM support_messages WHERE id = $1 AND session_id = $2`,
    [messageId, sessionId]
  )
  if (!msg) throw new ReactionError('Message not found', 404)
  if (!msg.provider_sid) throw new ReactionError("This message can't be reacted to")
  if (Date.now() - new Date(msg.created_at).getTime() > MAX_AGE_MS) throw new ReactionError('WhatsApp only allows reactions to messages from the last 30 days')
  const phone = normalizeWhatsAppPhone(await customerPhone(session))
  if (!phone) throw new ReactionError('No WhatsApp number for this customer')

  const provider = await getWhatsAppProvider(chatAudience(session))
  if (!provider.configured || !provider.sendReaction) throw new ReactionError("This WhatsApp number can't send reactions")
  try {
    await provider.sendReaction(phone, msg.provider_sid, emoji.trim())
  } catch (err) {
    throw new ReactionError(err instanceof Error ? err.message : 'WhatsApp rejected the reaction', 502)
  }
  await setReactions(messageId, 'business', emoji)
  const fresh = await getMessage(messageId)
  if (!fresh) throw new ReactionError('Message not found', 404)
  return fresh.message
}
