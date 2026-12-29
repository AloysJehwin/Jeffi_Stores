import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { tenantCacheKey } from '@/lib/catalog/site-controls'
import { isEuropeanStore } from '@/lib/legals/europe'
import type { StoreRegion } from '@/lib/region/store-region'
import { chargesForDelivery, zoneFromRow, type ShippingZone } from '@/lib/shipping/zones'

export const ZONE_COLUMNS = `id, name, countries, postcodes, sort_order, base_rate, weight_bands, free_shipping_threshold,
  transit_days_min, transit_days_max, is_active`

/** Every zone of the store, active or not, in the order they are tried. Not cached: a checkout reads it once or twice. */
export async function loadShippingZones(): Promise<ShippingZone[]> {
  const rows = await queryMany<Record<string, unknown>>(
    `SELECT ${ZONE_COLUMNS} FROM shipping_zones ORDER BY sort_order, created_at, id`
  )
  return rows.map(zoneFromRow)
}

const TTL_MS = 30_000
const extra = new Map<string, { value: boolean; expiresAt: number }>()

/** Whether prices say that delivery is extra: in Europe they must, where a delivery can cost something. Every page
 *  reads it, so it is kept for 30 s per store. */
export async function deliveryIsExtra(region: Pick<StoreRegion, 'country'>): Promise<boolean> {
  if (!isEuropeanStore(region.country)) return false
  let known: { value: boolean; expiresAt: number } | undefined
  try {
    const key = await tenantCacheKey()
    known = extra.get(key)
    if (known && Date.now() < known.expiresAt) return known.value
    const value = chargesForDelivery(await loadShippingZones())
    extra.set(key, { value, expiresAt: Date.now() + TTL_MS })
    return value
  } catch {
    return known?.value ?? false
  }
}
