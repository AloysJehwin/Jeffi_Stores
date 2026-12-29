import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { logMessage } from '@/lib/shared/message-log'
import { stopWhatsAppNews } from '@controller/lib/ecom/whatsapp-opt-in'
import { isOptOut } from '@controller/lib/outreach/opt-out'
import { addOwnerMessage, addSystemNote, findOwnerByEmail, findOwnerByPhone, openConversation } from './store'
import type { OwnerMessage, SupportAttachment } from './types'

// Owner messages into the controller inbox: the flagship's ecom WhatsApp number, help@ mail and the dashboard Help
// chat. The flagship's customer inbox (support_sessions) no longer receives them.

const bare = (addr: string) => addr.replace(/^whatsapp:/i, '').trim()

export interface OwnerWhatsAppInput {
  provider: 'twilio' | 'aws'
  providerSid: string | null
  from: string
  to: string
  text: string
  profileName?: string | null
  media: Array<{ ref: string; mime: string; filename?: string | null }>
}

/** A message to the ecom number. Media isn't copied; the thread lists what was sent. */
export async function handleOwnerWhatsApp(m: OwnerWhatsAppInput): Promise<{ conversationId: string; message: OwnerMessage } | null> {
  const phone = bare(m.from)
  const owner = await findOwnerByPhone(phone)
  logMessage({
    channel: 'whatsapp',
    direction: 'inbound',
    to: bare(m.to),
    from: phone,
    body: m.text || (m.media.length ? `[${m.media.length} attachment(s)]` : ''),
    kind: 'owner_support',
    status: 'received',
    providerSid: m.providerSid,
    provider: m.provider,
  })
  if (isOptOut(m.text)) await stopWhatsAppNews(phone)
  const conv = await openConversation({
    ownerId: owner?.ownerId ?? null,
    tenantId: owner?.tenantId ?? null,
    channel: 'whatsapp',
    contactName: m.profileName?.slice(0, 200) || owner?.name || null,
    contactPhone: phone,
  })
  const attachments: SupportAttachment[] = m.media.slice(0, 10).map(x => ({ name: x.filename ?? null, mime: x.mime || null, size: null }))
  const body = m.text.trim() || (attachments.length ? `[${attachments.length} attachment(s) on WhatsApp]` : '')
  if (!body) return null
  const message = await addOwnerMessage({ conversationId: conv.id, channel: 'whatsapp', body, provider: m.provider, providerMessageId: m.providerSid, attachments })
  return message ? { conversationId: conv.id, message } : null
}

export interface OwnerEmailInput {
  sesId: string
  messageId: string | null
  from: string
  fromName: string | null
  subject: string
  text: string
  /** help+<token>: continues that conversation. */
  token: string | null
  /** DMARC, or SPF and DKIM, passed: only then is the From address matched to an owner. */
  verified: boolean
  attachments: Array<{ filename: string | null; contentType: string; size: number }>
}

export async function handleOwnerEmail(m: OwnerEmailInput): Promise<{ conversationId: string; message: OwnerMessage } | null> {
  const from = m.from.trim().toLowerCase()
  const body = m.text.trim() || (m.attachments.length ? `[${m.attachments.length} attachment(s) by email]` : '')
  if (!body) return null
  const owner = m.verified ? await findOwnerByEmail(from) : null
  // A reply to one of our answers continues that conversation, when it comes from the same person.
  let convId: string | null = null
  if (m.token) {
    const r = await controlPlanePool().query(
      `SELECT c.id FROM owner_support_conversations c LEFT JOIN owners o ON o.id = c.owner_id
        WHERE c.reply_token = $1 AND (lower(c.contact_email) = $2 OR lower(o.email) = $2)`,
      [m.token, from]
    )
    convId = r.rows[0]?.id ?? null
  }
  if (convId) {
    await controlPlanePool().query(`UPDATE owner_support_conversations SET channel = 'email', contact_email = COALESCE(contact_email, $2), updated_at = now() WHERE id = $1`, [convId, from])
  } else {
    const conv = await openConversation({
      ownerId: owner?.ownerId ?? null,
      tenantId: owner?.tenantId ?? null,
      channel: 'email',
      contactName: m.fromName?.slice(0, 200) || owner?.name || null,
      contactEmail: from,
      subject: m.subject.trim().slice(0, 255) || null,
    })
    convId = conv.id as string
    if (!m.verified) await addSystemNote(convId, 'email', `Sender not verified (SPF/DKIM/DMARC did not pass): not matched to an owner account.`)
  }
  const message = await addOwnerMessage({
    conversationId: convId,
    channel: 'email',
    body,
    provider: 'ses',
    providerMessageId: m.sesId,
    emailMessageId: m.messageId,
    attachments: m.attachments.slice(0, 10).map(a => ({ name: a.filename, mime: a.contentType, size: a.size })),
  })
  return message ? { conversationId: convId, message } : null
}

/** A signed-in owner's Help chat message, about the store they have selected. */
export async function handleOwnerChat(
  owner: { id: string; email: string; name: string | null },
  tenantId: string,
  text: string,
  attachments: SupportAttachment[] = []
): Promise<{ conversationId: string; message: OwnerMessage }> {
  const conv = await openConversation({ ownerId: owner.id, tenantId, channel: 'chat', contactName: owner.name, contactEmail: owner.email })
  // Help chat messages carry no provider id, so they are never deduplicated.
  const message = await addOwnerMessage({ conversationId: conv.id, channel: 'chat', body: text, attachments })
  return { conversationId: conv.id, message: message! }
}
