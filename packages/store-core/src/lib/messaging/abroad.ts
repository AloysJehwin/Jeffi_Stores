import { abroadPriceInr, countryOfNumber } from '@jeffi/pricing'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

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

/** The destination's price of a WhatsApp chat message from a store outside India; undefined where the usual price holds:
 *  in India, and on a number Meta bills to the store. */
export async function chatPriceAbroad(to: string, provider: string): Promise<number | undefined> {
  if (provider === 'meta') return undefined
  const { isIndia } = await getStoreRegion().catch(() => INDIA_REGION)
  const country = isIndia ? null : countryOfNumber(to)
  return country ? (abroadPriceInr('whatsapp', country) ?? undefined) : undefined
}
