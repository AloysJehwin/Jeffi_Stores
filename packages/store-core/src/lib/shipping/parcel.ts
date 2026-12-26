import 'server-only'
import { queryOne } from '@/lib/shared/db'

// What an order's row says of its parcel, for the shopper: who carries it, its number and the carrier's public page.

export interface ParcelColumns {
  awb_number?: string | null
  /** An old column nothing fills any more: a parcel's number is in awb_number. */
  tracking_number?: string | null
  tracking_url?: string | null
  courier_name?: string | null
  shipping_provider?: string | null
  delhivery_shipment_id?: string | null
}

const byDelhivery = (o: ParcelColumns) => (o.shipping_provider ?? 'delhivery') === 'delhivery'

export const parcelNumber = (o: ParcelColumns): string => o.awb_number || o.tracking_number || ''

/** The carrier's name; a Delhivery parcel is saved without one. */
export const parcelCarrier = (o: ParcelColumns): string =>
  !byDelhivery(o) ? (o.courier_name ?? '') : parcelNumber(o) || o.delhivery_shipment_id ? 'Delhivery' : ''

/** The order's own link; a Delhivery parcel, saved without one, gets Delhivery's page. */
export function trackingPage(o: ParcelColumns): string | null {
  if (o.tracking_url) return o.tracking_url
  const number = parcelNumber(o)
  return number && byDelhivery(o) ? `https://www.delhivery.com/track/package/${encodeURIComponent(number)}` : null
}

/** An order's parcel, once it has a number. Never throws: a mail goes out without it. */
export async function orderParcel(orderId: string): Promise<{ carrier: string; number: string; page: string | null } | null> {
  try {
    const o = await queryOne<ParcelColumns>(
      `SELECT awb_number, tracking_number, tracking_url, courier_name, shipping_provider FROM orders WHERE id = $1`,
      [orderId]
    )
    const number = o ? parcelNumber(o) : ''
    return o && number ? { carrier: parcelCarrier(o), number, page: trackingPage(o) } : null
  } catch {
    return null
  }
}
