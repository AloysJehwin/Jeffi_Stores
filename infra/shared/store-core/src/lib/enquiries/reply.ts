import 'server-only'
import type { z } from 'zod'
import { sendAdminContactEmail } from '@/lib/email'
import { queryOne } from '@/lib/shared/db'
import type { AgentRef } from '@/lib/support/admin'
import { InboxError } from '@/lib/support/inbox/errors'
import type { PhoneChatInfo } from '@/lib/whatsapp/order-chat-types'
import { phoneChat, REFUSED, sendToPhone, type phoneChatSchema, type SentToPhone } from '@/lib/whatsapp/phone-chat'
import { replied } from './change'
import { sourceName } from './sources'

// A staff member's answer to a buyer, by WhatsApp from the store's own number or by mail. Nothing goes out by itself.

interface BuyerRow {
  source: string
  name: string | null
  phone: string | null
  email: string | null
  product: string | null
}

const buyerOf = (id: string) =>
  queryOne<BuyerRow>(
    `SELECT source, COALESCE(buyer_name, buyer_company) AS name, COALESCE(buyer_phone, buyer_phone_alt) AS phone, COALESCE(buyer_email, buyer_email_alt) AS email,
            COALESCE(product_name, category_name) AS product
       FROM channel_enquiries WHERE id = $1::uuid`,
    [id]
  )

export interface EnquiryChatInfo extends PhoneChatInfo {
  source: string
  product: string | null
}

/** What the "Reply on WhatsApp" panel shows before anything is sent. */
export async function enquiryChat(id: string): Promise<EnquiryChatInfo> {
  const b = await buyerOf(id)
  if (!b) throw new InboxError('Enquiry not found', 404)
  return { ...(await phoneChat(b.phone)), customer: { name: b.name, phone: b.phone }, source: sourceName(b.source), product: b.product }
}

export async function textBuyer(agent: AgentRef, id: string, input: z.infer<typeof phoneChatSchema>): Promise<SentToPhone> {
  const info = await enquiryChat(id)
  if (info.state === 'no_phone') throw new InboxError('This enquiry has no WhatsApp number', 422, 'no_phone')
  const refused = REFUSED[info.state]
  if (refused) throw refused()
  const sent = await sendToPhone(agent, info.customer, input, {
    about: [`Enquiry on ${info.source}`, info.product].filter(Boolean).join(' · '),
    note: `Enquiry on ${info.source}`,
  })
  await replied(id)
  return sent
}

export type MailOutcome = 'sent' | 'missing' | 'no_mail' | 'failed'

export async function mailBuyer(id: string, input: { subject: string; body: string }): Promise<MailOutcome> {
  const b = await buyerOf(id)
  if (!b) return 'missing'
  if (!b.email) return 'no_mail'
  const r = await sendAdminContactEmail(b.email, b.name ?? '', input.subject, input.body, { layout: 'message', entityType: 'channel_enquiries', entityId: id })
  if (!r.success) return 'failed'
  await replied(id)
  return 'sent'
}
