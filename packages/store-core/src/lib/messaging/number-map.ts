import { AUDIENCE_CHANNELS, PLATFORM_TENANT_ID, type MessagingChannel, type SenderAudience } from '@/lib/messaging/audiences'
import type { TenantSenderMeta } from '@/lib/messaging/tenant-senders'

// Settings → Numbers: which number each kind of message really goes out from, with the fallbacks of getTenantSender and
// ownSender written out (audience's own number, else the customer one, else the platform's for Jeffi Stores).

/** own: assigned to this use. platform: the platform account's number. customer: borrowed from the customer row. */
export type NumberSource = 'own' | 'platform' | 'customer' | 'none'

export interface NumberUse {
  audience: SenderAudience
  channel: MessagingChannel
  number: string | null
  source: NumberSource
  /** A number assigned here that isn't sending yet (WhatsApp still has to bring it online). */
  pending: string | null
}

export type PlatformNumbers = Partial<Record<MessagingChannel, { from: string } | null>>

const ORDER: SenderAudience[] = ['customer', 'admin', 'inbox', 'ecom']
// Staff have no SMS number of their own: their codes by SMS go out from the customer sender.
const channelsOf = (a: SenderAudience): MessagingChannel[] => (a === 'admin' ? ['whatsapp', 'sms'] : AUDIENCE_CHANNELS[a])

export function numberMap(tenantId: string, senders: Pick<TenantSenderMeta, 'audience' | 'channel' | 'sender' | 'status'>[], platform: PlatformNumbers | null): NumberUse[] {
  const flagship = tenantId === PLATFORM_TENANT_ID
  const row = (a: SenderAudience, ch: MessagingChannel, status: 'active' | 'pending') => senders.find(s => s.audience === a && s.channel === ch && s.status === status)?.sender ?? null
  const customer = (ch: MessagingChannel): Pick<NumberUse, 'number' | 'source'> => {
    const own = row('customer', ch, 'active')
    if (own) return { number: own, source: 'own' }
    return flagship ? { number: platform?.[ch]?.from ?? null, source: 'platform' } : { number: null, source: 'none' }
  }
  return ORDER.filter(a => flagship || a !== 'ecom').flatMap(audience =>
    channelsOf(audience).map(channel => {
      const pending = row(audience, channel, 'pending')
      if (audience === 'customer') return { audience, channel, pending, ...customer(channel) }
      const own = row(audience, channel, 'active')
      if (own) return { audience, channel, pending, number: own, source: 'own' as const }
      const c = customer(channel)
      if (audience === 'inbox' || c.source === 'none') return { audience, channel, pending, number: null, source: 'none' as const }
      return { audience, channel, pending, number: c.number, source: 'customer' as const }
    })
  )
}

/** What is left of it outside India: the store's own numbers for its shoppers. Staff codes go by email, and there is no inbox. */
export const usesAbroad = (uses: NumberUse[]): NumberUse[] => uses.filter(u => u.audience === 'customer' && !!(u.number || u.pending))

/** `+18722179910` as `+1 (872) 217-9910`, an Indian mobile with or without 91 as `+91 82207 69012`; a DLT header or anything else as it is. */
export function showNumber(sender: string): string {
  const s = sender.trim()
  const d = s.replace(/[\s()-]/g, '')
  const us = d.match(/^\+?1(\d{3})(\d{3})(\d{4})$/)
  if (us) return `+1 (${us[1]}) ${us[2]}-${us[3]}`
  const india = d.match(/^(?:\+?91)?([6-9]\d{4})(\d{5})$/)
  return india ? `+91 ${india[1]} ${india[2]}` : s
}

const digits = (v: string | null) => (v ?? '').replace(/\D/g, '')

/** Whether a chat to this number reaches the admin: it is one the store answers on (customers' or the inbox's). */
export const reachesAdmin = (uses: NumberUse[], whatsapp: string): boolean =>
  uses.some(u => u.channel === 'whatsapp' && (u.audience === 'customer' || u.audience === 'inbox') && !!u.number && digits(u.number) === digits(whatsapp))
