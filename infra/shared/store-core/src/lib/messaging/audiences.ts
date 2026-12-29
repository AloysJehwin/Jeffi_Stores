// Who a store's numbers serve and on which channels. No server imports: client components read it too.

export type MessagingChannel = 'sms' | 'whatsapp'
// inbox: the WhatsApp number a store links in Conversations > WhatsApp (Meta Cloud API). Only its chats use it: the
// app's own messages (OTPs, order updates, campaigns) never send from it, and it never stands in for another audience.
// api (flagship only): the WhatsApp API service and SMS service, what ecom workspaces send from (Play, Bulk messages,
// /v1) when they have no number of their own. Dedicated: its number serves nothing else (number-roles.ts).
// team (flagship only): Team WhatsApp, the platform team's chats with leads a workflow handed off. Never borrowed.
export type SenderAudience = 'customer' | 'admin' | 'ecom' | 'inbox' | 'api' | 'team'

export const SENDER_AUDIENCES: readonly SenderAudience[] = ['customer', 'admin', 'ecom', 'inbox', 'api', 'team']

export const PLATFORM_TENANT_ID = '00000000-0000-0000-0000-000000000000'

export const isSenderAudience = (v: unknown): v is SenderAudience => typeof v === 'string' && (SENDER_AUDIENCES as readonly string[]).includes(v)

/** The audiences the platform assigns numbers to (not the store's own inbox): the flagship also has the ecom portal's,
 *  the API service's and Team WhatsApp. */
export const audiencesFor = (tenantId: string): SenderAudience[] =>
  tenantId === PLATFORM_TENANT_ID ? ['customer', 'admin', 'ecom', 'api', 'team'] : ['customer', 'admin']

/** The channels each audience has its own number on. Staff are reached on WhatsApp only: an SMS to staff (a sign-in
 *  code) goes out from the customer SMS sender, the DLT header, which names the store, not an audience. */
export const AUDIENCE_CHANNELS: Record<SenderAudience, MessagingChannel[]> = {
  customer: ['whatsapp', 'sms'],
  admin: ['whatsapp'],
  ecom: ['whatsapp', 'sms'],
  inbox: ['whatsapp'],
  api: ['whatsapp', 'sms'],
  team: ['whatsapp'],
}

/** The row a lookup takes when the audience has none of its own: inbox and team never borrow, the API service uses
 *  the ecom portal's (a crossing Providers → Numbers warns about), the rest the customer row. */
export const FALLBACK_AUDIENCE: Record<SenderAudience, SenderAudience> = {
  customer: 'customer',
  admin: 'customer',
  ecom: 'customer',
  inbox: 'inbox',
  api: 'ecom',
  team: 'team',
}

export const CHANNEL_LABEL: Record<MessagingChannel, string> = { sms: 'SMS', whatsapp: 'WhatsApp' }
export const AUDIENCE_LABEL: Record<SenderAudience, string> = {
  customer: 'Customer-facing',
  admin: 'Admin-facing',
  ecom: 'Ecom portal',
  inbox: 'WhatsApp inbox',
  api: 'API service',
  team: 'Team WhatsApp',
}
