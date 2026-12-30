import 'server-only'
import { z } from 'zod'
import { cloudContacts, cloudLocation } from '@jeffi/api-contracts'
import { sendWhatsAppDirect } from '@/lib/shared/whatsapp'
import { chatAudience } from '@/lib/whatsapp/scope'
import { postMessage } from '@/lib/support/messages'
import { chatPhone, isWhatsAppChat, windowOf } from '@/lib/support/inbox/common'
import { InboxError, windowClosed } from '@/lib/support/inbox/errors'
import { takeChat } from '@/lib/whatsapp/products'
import type { AgentRef } from '@/lib/support/admin'
import type { SessionRow } from '@/lib/support/sessions'
import type { ContactsPayload, LocationPayload, SupportMessage } from '@/lib/support/types'

// Staff-shared location pin or contact cards (Meta Cloud API), window open only.

const label = z.string().trim().max(1000).nullish()

export const shareSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('location'), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), name: label, address: label }),
  z.object({
    type: z.literal('contacts'),
    contacts: z.array(z.object({ name: z.string().trim().min(1).max(100), phones: z.array(z.string().trim().regex(/^\+?\d{5,20}$/)).min(1).max(5) })).min(1).max(5),
  }),
])

export type ShareInput = z.infer<typeof shareSchema>

/** A short plain summary for the thread and search. */
export function shareText(input: ShareInput): string {
  if (input.type === 'location') {
    const where = input.name || input.address
    return `Location: ${where ? `${where} ` : ''}https://maps.google.com/?q=${input.lat},${input.lng}`
  }
  return input.contacts.map(c => `Contact: ${c.name} ${c.phones.join(', ')}`).join('\n')
}

export async function shareToChat(session: SessionRow, input: ShareInput, agent: AgentRef): Promise<SupportMessage> {
  if (!isWhatsAppChat(session) || session.wa_provider !== 'meta') throw new InboxError('Sharing only works in WhatsApp chats on the store number.', 400, 'not_meta')
  if (!windowOf(session).open) throw windowClosed()
  const phone = await chatPhone(session)
  if (!phone) throw new InboxError('This chat has no WhatsApp number.', 400)
  const full: Record<string, unknown> = input.type === 'location' ? cloudLocation(phone, input) : cloudContacts(phone, input.contacts)
  const { messaging_product: _p, recipient_type: _r, to: _t, ...cloud } = full
  const sid = await sendWhatsAppDirect({ phone, cloud, kind: 'support_reply', audience: chatAudience(session) })
  if (!sid) throw new InboxError('Could not send on WhatsApp', 502)
  const payload: LocationPayload | ContactsPayload = input.type === 'location' ? { type: 'location', lat: input.lat, lng: input.lng, name: input.name || null, address: input.address || null } : { type: 'contacts', contacts: input.contacts }
  const chat = await takeChat(session, agent)
  // Already delivered: inbound skips the relay; the sid keeps the status ticks working.
  return postMessage({ session: chat, sender: 'admin', adminId: agent.adminId, text: shareText(input), payloads: [payload], provider: 'meta', providerSid: sid, inbound: true })
}
