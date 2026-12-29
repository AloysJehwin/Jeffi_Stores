import 'server-only'
import { query } from '@/lib/shared/db'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { isAdvancement } from '@/lib/shipping/shipment-status'
import { applyCourierEdd } from '@/lib/shipping/courier-edd'
import { MANUAL_PROVIDER_ID, providerForOrder } from '@/lib/shipping/providers'
import type { Tracking } from '@/lib/shipping/tracking-types'

// Live tracking for one order's AWB, on the carrier the order shipped with. Advances
// orders.shipment_status and the courier EDD as a side effect (attributed to the carrier in the change log).
// An own-carrier shipment returns the merchant's timeline instead.

export type { Tracking } from '@/lib/shipping/tracking-types'
export { TrackingError } from '@/lib/shipping/tracking-types'

export async function trackOrder(order: {
  id: string
  awb_number: string | null
  shipment_status: string | null
  shipping_provider?: string | null
}): Promise<Tracking | null> {
  if (!order.awb_number) return null
  if (order.shipping_provider === MANUAL_PROVIDER_ID) return (await import('@/lib/shipping/manual-tracking')).manualTracking(order.id)
  const provider = providerForOrder(order)
  const tracking = await provider.track(order.awb_number)
  if (!tracking) return null

  await runWithAuditActor(provider.id, async () => {
    if (isAdvancement(order.shipment_status as any, tracking.shipmentStatus as any)) {
      await query(`UPDATE orders SET shipment_status = $2, updated_at = NOW() WHERE id = $1`, [order.id, tracking.shipmentStatus]).catch(() => {})
    }
    await applyCourierEdd(order.id, tracking.expectedDelivery, tracking.shipmentStatus as any).catch(() => {})
  })

  const { chargedWeightKg: _w, courierName: _c, isNdr: _n, ...plain } = tracking
  return { ...plain, awb: tracking.awb }
}
