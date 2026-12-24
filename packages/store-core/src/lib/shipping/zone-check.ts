import 'server-only'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { loadShippingZones } from '@/lib/shipping/zones-load'
import { zoneCharge, zoneFor, type ZoneMiss } from '@/lib/shipping/zones'
import type { PincodeServiceability } from '@/lib/shipping/delhivery'

// Kept apart from serviceability.ts so the address change can use it without loading the carriers.

export type DeliveryCheck = PincodeServiceability & {
  /** Outside India, why no zone takes the address. */
  miss?: ZoneMiss
  /** Outside India: a zone takes the address, but not a parcel this heavy. */
  tooHeavy?: boolean
}

/**
 * Outside India the store's shipping zones decide whether an address is delivered to, with no carrier asked: there is
 * never a courier account there. Null for a store in India, whose carrier still decides. A region that can't be read
 * answers India, as everywhere else.
 */
export async function zoneServiceability(
  postcode: string,
  country?: string | null,
  /** The parcel's grams, read only once a zone takes the address; null when it can't be told. */
  weighParcel?: () => Promise<number | null>
): Promise<DeliveryCheck | null> {
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  if (region.isIndia) return null
  const found = zoneFor(await loadShippingZones(), String(country || region.country), String(postcode ?? ''))
  if (!found.zone) return { serviceable: false, pickup: false, cod: false, prepaid: false, miss: found.miss }
  const grams = weighParcel ? await weighParcel() : null
  if (grams != null && !zoneCharge(found.zone, { weightGrams: grams, subtotal: 0, currency: region.currency })) {
    return { serviceable: false, pickup: false, cod: false, prepaid: false, tooHeavy: true }
  }
  return { serviceable: true, pickup: false, cod: false, prepaid: true }
}
