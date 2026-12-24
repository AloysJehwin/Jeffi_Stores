import 'server-only'
import { queryMany } from '@/lib/shared/db'
import { zoneFromRow, type ShippingZone } from '@/lib/shipping/zones'

export const ZONE_COLUMNS = `id, name, countries, postcodes, sort_order, base_rate, weight_bands, free_shipping_threshold,
  transit_days_min, transit_days_max, is_active`

/** Every zone of the store, active or not, in the order they are tried. Not cached: a checkout reads it once or twice. */
export async function loadShippingZones(): Promise<ShippingZone[]> {
  const rows = await queryMany<Record<string, unknown>>(
    `SELECT ${ZONE_COLUMNS} FROM shipping_zones ORDER BY sort_order, created_at, id`
  )
  return rows.map(zoneFromRow)
}
