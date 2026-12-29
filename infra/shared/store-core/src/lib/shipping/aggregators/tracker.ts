import 'server-only'
import { orderAddressSql } from '@jeffi/gst'
import { query, queryOne } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { addressCountryCode } from '@/lib/shared/address-formats'
import { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'
import { createShip24Tracker, ship24Number } from './ship24'
import { ship24Account } from './ship24-account'

// Automatic tracking of a parcel sent with the store's own carrier, for a store outside India with Ship24 connected:
// saving a tracking number registers a Ship24 tracker in the background (order_trackers keeps its state), and Ship24's
// webhook then writes the updates. A failure never touches the saved number; staff read the state in the shipment box.

export type AutoTrackingState = 'pending' | 'on' | 'not_connected' | 'refused' | 'failed' | 'off'

export interface AutoTracking {
  state: AutoTrackingState
  /** Ship24's error code when it said no (or 'unauthorized', 'quota', 'no_plan', 'unavailable'). */
  reason: string | null
}

type OrderRow = { id: string; awb_number: string | null; courier_name: string | null; shipping_provider: string | null; shipping_address: unknown }
type TrackerRow = { tracking_number: string; state: AutoTrackingState; reason: string | null }

const save = (orderId: string, number: string, state: AutoTrackingState, reason: string | null, trackerId: string | null = null) =>
  query(
    `INSERT INTO order_trackers (order_id, provider, tracking_number, tracker_id, state, reason, updated_at)
     VALUES ($1, 'ship24', $2, $3, $4, $5, NOW())
     ON CONFLICT (order_id) DO UPDATE SET tracking_number = EXCLUDED.tracking_number, tracker_id = EXCLUDED.tracker_id,
       state = EXCLUDED.state, reason = EXCLUDED.reason, updated_at = NOW()`,
    [orderId, number, trackerId, state, reason]
  )

/**
 * Registers the order's current tracking number with Ship24 (again when the number changed). Indian stores and
 * stores without Ship24 send nothing. Returns the state written, or null when nothing was to be done.
 */
export async function registerShip24Tracker(orderId: string): Promise<AutoTracking | null> {
  const region = await getStoreRegion()
  if (region.isIndia) return null
  const order = await queryOne<OrderRow>(
    `SELECT o.id, o.awb_number, o.courier_name, o.shipping_provider, ${orderAddressSql('o')} AS shipping_address FROM orders o WHERE o.id = $1`,
    [orderId]
  )
  if (!order?.awb_number || order.shipping_provider !== MANUAL_PROVIDER_ID) return null
  const account = await ship24Account(await billingTenantId())
  if (!account) return null
  const number = ship24Number(order.awb_number) ?? order.awb_number.replace(/\s+/g, '')
  const current = await queryOne<TrackerRow>(`SELECT tracking_number, state, reason FROM order_trackers WHERE order_id = $1`, [orderId])
  if (current && current.tracking_number === number && current.state === 'on') return { state: 'on', reason: null }

  await save(orderId, number, 'pending', null)
  const r = await createShip24Tracker(account.apiKey, {
    trackingNumber: order.awb_number,
    carrier: order.courier_name,
    destinationCountry: addressCountryCode(order.shipping_address, region.country),
    orderRef: order.id,
  })
  if (r.ok) {
    await save(orderId, number, 'on', null, r.value.trackerId)
    return { state: 'on', reason: null }
  }
  const result: AutoTracking = { state: r.reason === 'refused' ? 'refused' : r.reason === 'unauthorized' ? 'not_connected' : 'failed', reason: r.code ?? r.reason }
  await save(orderId, number, result.state, result.reason)
  return result
}

/** Starts the registration without waiting for it; any failure is logged (without the key) and kept in order_trackers. */
export function registerShip24TrackerLater(orderId: string): void {
  void registerShip24Tracker(orderId).catch(err => {
    console.error('[ship24] tracker not registered', { orderId, error: err instanceof Error ? err.name : 'unknown' })
  })
}

/** What the shipment box shows for an own-carrier order of a store abroad; null in an Indian store. */
export async function autoTracking(orderId: string): Promise<AutoTracking | null> {
  const region = await getStoreRegion()
  if (region.isIndia) return null
  const [account, row, order] = await Promise.all([
    ship24Account(await billingTenantId()),
    queryOne<TrackerRow>(`SELECT tracking_number, state, reason FROM order_trackers WHERE order_id = $1`, [orderId]),
    queryOne<{ awb_number: string | null }>(`SELECT awb_number FROM orders WHERE id = $1`, [orderId]),
  ])
  if (!account) return { state: 'not_connected', reason: null }
  const number = order?.awb_number ? (ship24Number(order.awb_number) ?? order.awb_number.replace(/\s+/g, '')) : null
  // No tracker yet, or one for a number since changed: saving the number again registers it.
  if (!row || !number || row.tracking_number !== number) return { state: 'off', reason: null }
  return { state: row.state, reason: row.reason }
}
