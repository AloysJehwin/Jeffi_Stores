// Cloud API payload helpers shared by the Meta and AWS WhatsApp providers (both send Cloud JSON).

/** Quote a message: `context.message_id` only applies to a wamid. */
export function withReplyContext<T extends object>(message: T, replyTo?: string | null): T & { context?: { message_id: string } } {
  return replyTo && replyTo.startsWith('wamid.') ? { ...message, context: { message_id: replyTo } } : message
}

/** A reaction to one of the customer's messages; an empty emoji removes ours. */
export function cloudReaction(to: string, messageId: string, emoji: string) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: to.replace(/^\+/, ''),
    type: 'reaction',
    reaction: { message_id: messageId, emoji },
  }
}
