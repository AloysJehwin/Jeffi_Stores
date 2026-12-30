import { abroadPriceInr, countryOfNumber } from '@jeffi/pricing'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import type { MessagingChannel } from '@/lib/messaging/audiences'

// SMS and WhatsApp of a store outside India: from its own number, to the countries that number reaches, at the
// destination's price (messaging-service/src/abroad.ts has the same rules). Marketing isn't sent abroad, so its senders
// keep asking the Site Controls flags, which read false there.

/** Whether a store outside India reaches this number (E.164) on the channel. False in India, and when it can't be told. */
export async function reachesAbroad(channel: 'sms' | 'whatsapp', to: string): Promise<boolean> {
  try {
    const { reach } = await getSiteControls()
    return !!reach && countryOfNumber(to, reach[channel]) !== null
  } catch {
    return false
  }
}

export interface OrderUpdates {
  /** What the shopper gets besides the email. */
  channel: 'email' | MessagingChannel
  /** What the store has a number for. */
  offered: MessagingChannel[]
  /** Those that reach the shopper's verified phone. */
  reachable: MessagingChannel[]
}

/** How a shopper of a store outside India gets order updates: chosen on the account page, not by the sign-in channel as
 *  in India. Null where the store has no number for them. */
export async function orderUpdates(user: { phone?: string | null; phone_verified?: boolean | null; notification_channel?: string | null }): Promise<OrderUpdates | null> {
  const { reach } = await getSiteControls()
  if (!reach) return null
  const offered = (['sms', 'whatsapp'] as const).filter(c => reach[c].length)
  if (!offered.length) return null
  const phone = user.phone_verified ? user.phone : null
  const reachable = offered.filter(c => !!phone && countryOfNumber(phone, reach[c]) !== null)
  return { channel: reachable.find(c => c === user.notification_channel) ?? 'email', offered, reachable }
}

/** The destination's price of a WhatsApp chat message from a store outside India; undefined where the usual price holds:
 *  in India, and on a number Meta bills to the store. */
export async function chatPriceAbroad(to: string, provider: string): Promise<number | undefined> {
  if (provider === 'meta') return undefined
  const { isIndia } = await getStoreRegion().catch(() => INDIA_REGION)
  const country = isIndia ? null : countryOfNumber(to)
  return country ? (abroadPriceInr('whatsapp', country) ?? undefined) : undefined
}
