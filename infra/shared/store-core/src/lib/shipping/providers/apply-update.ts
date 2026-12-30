import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { sendOrderStatusUpdate } from '@/lib/email'
import { createAutoTask } from '@/lib/shared/auto-tasks'
import { isAdvancement, shipmentStatusToSyncType, type ShipmentStatus } from '@/lib/shipping/shipment-status'
import { applyCourierEdd } from '@/lib/shipping/courier-edd'
import { restoreOrderStock } from '@/lib/orders/order-stock'
import { notifyOrderDelivered, notifyOutForDelivery } from '@/lib/shared/notify'
import { queueAdsConversion } from '@/lib/google-ads/conversions/queue'
import { mayContactBuyer } from '@/lib/marketplace/buyer-contact'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

// Order-status moves for carriers whose status arrives as a normalised ShipmentStatus (Shiprocket poll
// and webhook). Same rules as the Delhivery sync route, keyed by the same sync codes.
const SYNC: Record<string, { orderStatus: string; setShippedAt?: boolean; setDeliveredAt?: boolean; clearAwb?: boolean; onlyIfCurrent: string[] }> = {
  PU: { orderStatus: 'shipped', setShippedAt: true, onlyIfCurrent: ['processing', 'confirmed', 'pending'] },
  IT: { orderStatus: 'shipped', setShippedAt: true, onlyIfCurrent: ['processing', 'confirmed', 'pending'] },
  OD: { orderStatus: 'out_for_delivery', setShippedAt: true, onlyIfCurrent: ['processing', 'confirmed', 'pending', 'shipped'] },
  DL: { orderStatus: 'delivered', setDeliveredAt: true, onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  RTO: { orderStatus: 'shipped', onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  'RTO-IT': { orderStatus: 'shipped', onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  'RTO-OT': { orderStatus: 'out_for_delivery', onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing', 'confirmed'] },
  'RTO-DL': { orderStatus: 'returned', clearAwb: true, onlyIfCurrent: ['out_for_delivery', 'shipped', 'processing'] },
}

export interface ShipmentUpdate {
  shipmentStatus: ShipmentStatus
  statusDateTime?: string | null
  courierEdd?: string | null
  courierName?: string | null
}

/** Applies one carrier status to an order (by id): forward-only shipment_status, courier EDD, order status, notifications. */
export async function applyShipmentUpdate(orderId: string, u: ShipmentUpdate): Promise<{ moved: boolean; orderStatus: string | null }> {
  const order = await queryOne<any>(
    `SELECT o.id, o.status, o.shipment_status, o.order_number, o.user_id, o.payment_mode, o.source, o.gclid, o.gbraid, o.wbraid,
            COALESCE(u.first_name || ' ' || u.last_name, o.customer_name) AS customer_name,
            COALESCE(u.email, o.customer_email) AS customer_email
     FROM orders o LEFT JOIN users u ON u.id = o.user_id WHERE o.id = $1`,
    [orderId]
  )
  if (!order) return { moved: false, orderStatus: null }

  if (isAdvancement(order.shipment_status, u.shipmentStatus)) {
    await query(`UPDATE orders SET shipment_status = $2, updated_at = NOW() WHERE id = $1`, [orderId, u.shipmentStatus]).catch(() => {})
  }
  await applyCourierEdd(orderId, u.courierEdd ?? null, u.shipmentStatus).catch(() => {})
  if (u.courierName) await query(`UPDATE orders SET courier_name = $2 WHERE id = $1 AND courier_name IS DISTINCT FROM $2`, [orderId, u.courierName]).catch(() => {})

  const code = shipmentStatusToSyncType(u.shipmentStatus)
  const rule = code ? SYNC[code] : undefined
  if (!rule || !rule.onlyIfCurrent.includes(order.status)) return { moved: false, orderStatus: null }

  const when = u.statusDateTime && !Number.isNaN(Date.parse(u.statusDateTime)) ? u.statusDateTime : null
  const sets = [`status = '${rule.orderStatus}'`, 'updated_at = NOW()']
  const params: unknown[] = [orderId]
  if (rule.setShippedAt) sets.push(when ? `shipped_at = LEAST(COALESCE(shipped_at, $2::timestamptz), $2::timestamptz)` : `shipped_at = COALESCE(shipped_at, NOW())`)
  if (rule.setDeliveredAt) sets.push(when ? `delivered_at = $2::timestamptz` : `delivered_at = NOW()`)
  if (rule.clearAwb) sets.push('awb_number = NULL')
  if (when && (rule.setShippedAt || rule.setDeliveredAt)) params.push(when)
  await query(`UPDATE orders SET ${sets.join(', ')} WHERE id = $1`, params).catch(() => {})

  if (rule.orderStatus === 'delivered' && order.payment_mode === 'cod') {
    await query(`UPDATE orders SET payment_status = 'cod_collected', updated_at = NOW() WHERE id = $1 AND payment_status = 'cod_pending'`, [orderId]).catch(() => {})
  }
  if (rule.orderStatus === 'delivered' || rule.orderStatus === 'returned') await queueAdsConversion(orderId, order).catch(() => {})
  if (order.customer_email && order.customer_name && mayContactBuyer(order.source)) {
    sendOrderStatusUpdate(order.customer_email, order.customer_name, order.order_number, orderId, rule.orderStatus, order.status).catch(() => {})
  }
  if (rule.orderStatus === 'delivered') notifyOrderDelivered(order.user_id, order.order_number).catch(() => {})
  else if (rule.orderStatus === 'out_for_delivery') notifyOutForDelivery(order.user_id, order.order_number).catch(() => {})
  if (rule.orderStatus === 'returned') restoreOrderStock(orderId).catch(() => {})
  if (u.shipmentStatus.startsWith('rto') && order.user_id) {
    const { isIndia } = await getStoreRegion().catch(() => INDIA_REGION)
    createAutoTask({
      userId: order.user_id,
      sourceKind: 'address_rto',
      sourceRefId: orderId,
      title: isIndia ? `Address RTO for #${order.order_number}` : `The parcel for #${order.order_number} is coming back`,
      description: isIndia
        ? `${u.courierName || 'The courier'} reported ${u.shipmentStatus}. Decide whether to refund or redispatch and contact the customer.`
        : `${u.courierName || 'The carrier'} is returning it. Decide whether to refund or send it again, and contact the customer.`,
      priority: 'high',
      dueInDays: 1,
    }).catch(() => {})
  }
  return { moved: true, orderStatus: rule.orderStatus }
}
