// Who a store's numbers serve and on which channels. No server imports: client components read it too.

export type MessagingChannel = 'sms' | 'whatsapp'
// inbox: the WhatsApp number a store links in Conversations > WhatsApp (Meta Cloud API). Only its chats use it: the
// app's own messages (OTPs, order updates, campaigns) never send from it, and it never stands in for another audience.
export type SenderAudience = 'customer' | 'admin' | 'ecom' | 'inbox'

export const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'

export const isSenderAudience = (v: unknown): v is SenderAudience => v === 'customer' || v === 'admin' || v === 'ecom' || v === 'inbox'

/** The audiences the platform assigns numbers to (not the store's own inbox): the flagship also has the ecom portal's number. */
export const audiencesFor = (tenantId: string): SenderAudience[] =>
  tenantId === PLATFORM_TENANT_ID ? ['customer', 'admin', 'ecom'] : ['customer', 'admin']

/** The channels each audience has its own number on. Staff are reached on WhatsApp only: an SMS to staff (a sign-in
 *  code) goes out from the customer SMS sender, the DLT header, which names the store, not an audience. */
export const AUDIENCE_CHANNELS: Record<SenderAudience, MessagingChannel[]> = {
  customer: ['whatsapp', 'sms'],
  admin: ['whatsapp'],
  ecom: ['whatsapp', 'sms'],
  inbox: ['whatsapp'],
}

export const CHANNEL_LABEL: Record<MessagingChannel, string> = { sms: 'SMS', whatsapp: 'WhatsApp' }
export const AUDIENCE_LABEL: Record<SenderAudience, string> = { customer: 'Customer-facing', admin: 'Admin-facing', ecom: 'Ecom portal', inbox: 'WhatsApp inbox' }
