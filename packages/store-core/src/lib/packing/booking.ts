import { query, queryOne } from '@/lib/shared/db'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { createOrderShipment } from '@/lib/shipping/create-shipment'
import { logMilestone } from './events'
import { getSession, requireStatus } from './session-core'
import { sessionPackages } from './sessions'
import { PackingError } from './types'

export interface BookResult {
  awb: string | null
  awbs: string[]
}

/** The one place the packing station books a shipment, from the session's sealed packages. */
export async function bookPackedSession(sessionId: string, adminId: string | null = null): Promise<BookResult> {
  const s = await getSession(sessionId)
  requireStatus(s, 'packed', 'labelled', 'awaiting_pickup')
  const packages = await sessionPackages(sessionId)
  if (packages.length === 0) throw new PackingError('Seal the box with a package first', 422)
  const order = await queryOne<{ awb_number: string | null }>(`SELECT awb_number FROM orders WHERE id = $1`, [s.orderId])
  // Abroad nothing is booked: the store's own carrier, with one tracking number per order typed on the order.
  if (!(await getStoreRegion().catch(() => INDIA_REGION)).isIndia) {
    if (!order?.awb_number) throw new PackingError('Stores outside India ship with their own carrier: add the tracking number to the order instead of booking.', 422)
    return { awb: order.awb_number, awbs: [order.awb_number] }
  }
  const others = await queryOne(`SELECT 1 FROM pack_sessions WHERE order_id = $1 AND id <> $2 AND status <> 'cancelled' LIMIT 1`, [s.orderId, sessionId])

  if (order?.awb_number) {
    if (others) throw new PackingError('This order already has an AWB and ships in parts: book this part from the provider panel, then enter its AWB on the package.', 409)
    // Already booked elsewhere: carry the AWB onto the package so dispatch can find it.
    await query(`UPDATE order_packages SET awb_number = COALESCE(awb_number, $2), provider = COALESCE(provider, 'delhivery'), updated_at = NOW() WHERE id = $1`, [packages[0].id, order.awb_number])
    return { awb: order.awb_number, awbs: [order.awb_number] }
  }
  if (others) throw new PackingError('This order ships in parts: book this part from the provider panel, then enter its AWB on the package.', 409)

  const loc = await queryOne<{ remote_name: string | null }>(
    `SELECT remote_name FROM warehouse_provider_locations WHERE warehouse_id = $1 AND provider = 'delhivery' AND remote_name IS NOT NULL ORDER BY (status = 'synced') DESC, updated_at DESC LIMIT 1`,
    [s.warehouseId]
  )
  const opts = {
    pickupLocation: loc?.remote_name ?? null,
    packages: packages.map(p => ({ weightGrams: p.weightGrams, lengthCm: p.lengthCm, breadthCm: p.breadthCm, heightCm: p.heightCm })),
    provider: 'delhivery',
  }
  // seam: round 1 adds provider and packages to createOrderShipment; until then they are ignored
  const res = await createOrderShipment(s.orderId, opts as Parameters<typeof createOrderShipment>[1])
  if (!res.ok) throw new PackingError(String((res.body as any)?.details ?? (res.body as any)?.error ?? 'Booking failed'), res.status >= 400 ? res.status : 502)

  const fresh = await queryOne<{ awb_number: string | null }>(`SELECT awb_number FROM orders WHERE id = $1`, [s.orderId])
  const body = res.body as { awb?: string; awbs?: string[] }
  const awbs = Array.isArray(body.awbs) && body.awbs.length ? body.awbs.map(String) : [fresh?.awb_number ?? body.awb ?? ''].filter(Boolean)
  for (let i = 0; i < packages.length && i < awbs.length; i++) {
    await query(`UPDATE order_packages SET awb_number = $2, provider = 'delhivery', updated_at = NOW() WHERE id = $1`, [packages[i].id, awbs[i]])
  }
  await logMilestone(sessionId, s.orderId, adminId, 'book', { awbs, pickupLocation: opts.pickupLocation }, awbs[0] ?? null)
  return { awb: awbs[0] ?? null, awbs }
}
