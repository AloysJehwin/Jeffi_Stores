import 'server-only'
import { orderAddressJoinSql } from '@jeffi/gst'
import { queryMany } from '@/lib/shared/db'

// Orders with an AWB not yet in a pickup request, and recent pickup requests: the Delhivery
// Pickups tab, its API and its exports.

export const EXCLUDE_STATUSES = [
  'shipped',
  'delivered',
  'granted',
  'cancelled',
  'returned',
  'return_requested',
  'return_approved',
  'return_received',
  'return_rejected',
]

/** `provider` scopes both lists to one carrier (NULL on a row is Delhivery); none keeps them all. */
export async function loadPickupLists(provider?: string | null) {
  const carrier = provider ? [provider] : []
  const orderCarrier = provider ? `AND COALESCE(o.shipping_provider, 'delhivery') = $${EXCLUDE_STATUSES.length + 1}` : ''
  const [orders, pickupHistory] = await Promise.all([
    queryMany(
      `
        SELECT o.id, o.order_number, o.awb_number, o.status, o.created_at, o.shipping_provider, o.courier_name,
               o.customer_name, sa.city, sa.state, sa.postal_code
        FROM orders o
        ${orderAddressJoinSql('sa', 'o')}
        WHERE o.awb_number IS NOT NULL
          AND o.shipping_provider IS DISTINCT FROM 'manual'
          AND o.payment_status = 'paid'
          AND o.status NOT IN (${EXCLUDE_STATUSES.map((_, i) => `$${i + 1}`).join(', ')})
          AND o.awb_number NOT IN (
            SELECT UNNEST(awbs) FROM delhivery_pickup_requests
            WHERE pickup_status IN ('pending', 'picked_up')
          )
          ${orderCarrier}
        ORDER BY o.created_at DESC
        LIMIT 100
      `,
      [...EXCLUDE_STATUSES, ...carrier]
    ),
    queryMany(
      `
        SELECT id, pickup_id, pickup_date, awb_count, awbs, raw_response, pickup_status, provider, created_at
        FROM delhivery_pickup_requests
        ${provider ? `WHERE COALESCE(provider, 'delhivery') = $1` : ''}
        ORDER BY created_at DESC
        LIMIT 20
      `,
      carrier
    ),
  ])
  return { orders: orders || [], pickupHistory: pickupHistory || [] }
}
