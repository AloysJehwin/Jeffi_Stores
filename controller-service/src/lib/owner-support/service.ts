import 'server-only'
import { deliverReply, type DeliveryTarget } from './deliver'
import { addTeamMessage, getConversation, getConversationRow, getMessage, markAwaitingOwner, setMessageStatus } from './store'
import type { OwnerConversation, OwnerMessage } from './types'

// A team reply: stored, sent over the conversation's channel, and settled to sent or failed. A failed send stays in
// the thread with its error for a retry.

async function target(row: Record<string, any>): Promise<DeliveryTarget> {
  const conv = await getConversation(row.id)
  return {
    id: row.id,
    channel: row.channel,
    contactPhone: row.contact_phone ?? null,
    contactEmail: row.contact_email ?? null,
    ownerEmail: conv?.ownerEmail ?? null,
    subject: row.subject ?? null,
    replyToken: row.reply_token,
    waWindowExpiresAt: row.wa_window_expires_at ? new Date(row.wa_window_expires_at).toISOString() : null,
    lastEmailMessageId: row.last_email_message_id ?? null,
  }
}

async function send(row: Record<string, any>, message: OwnerMessage, authorName: string): Promise<OwnerMessage> {
  const r = await deliverReply(await target(row), message.body, authorName)
  const settled = await setMessageStatus(message.id, r.ok ? 'sent' : 'failed', { error: r.error, provider: r.provider, providerMessageId: r.providerMessageId })
  if (r.ok) await markAwaitingOwner(row.id)
  return settled ?? message
}

export interface PostInput {
  conversationId: string
  kind: 'message' | 'note'
  body: string
  /** controller_users.id of the assigned controller user, if any. */
  authorId: string | null
  authorName: string
  aiDrafted?: boolean
}

export async function postTeamMessage(i: PostInput): Promise<{ message: OwnerMessage; conversation: OwnerConversation } | null> {
  const row = await getConversationRow(i.conversationId)
  if (!row) return null
  const stored = await addTeamMessage({
    conversationId: row.id,
    channel: row.channel,
    kind: i.kind,
    body: i.body,
    authorId: i.authorId,
    authorName: i.authorName,
    aiDrafted: i.aiDrafted,
  })
  const message = i.kind === 'note' ? stored : await send(row, stored, i.authorName)
  return { message, conversation: (await getConversation(row.id))! }
}

export type RetryResult = { ok: true; message: OwnerMessage; conversation: OwnerConversation } | { ok: false; status: 404 | 409; error: string }

/** Send a failed team message again, over the conversation's current channel. */
export async function retryTeamMessage(conversationId: string, messageId: string, authorName: string): Promise<RetryResult> {
  const row = await getConversationRow(conversationId)
  const m = row ? await getMessage(messageId) : null
  if (!row || !m || m.conversationId !== row.id) return { ok: false, status: 404, error: 'Message not found' }
  if (m.sender !== 'admin' || m.kind !== 'message' || m.status !== 'failed') return { ok: false, status: 409, error: 'Only a failed reply can be sent again' }
  await setMessageStatus(m.id, 'sending')
  const message = await send(row, { ...m, status: 'sending' }, m.authorName || authorName)
  return { ok: true, message, conversation: (await getConversation(row.id))! }
}
