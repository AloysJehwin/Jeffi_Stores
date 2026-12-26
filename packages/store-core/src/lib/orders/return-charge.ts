import { getBusinessValues } from '@/lib/catalog/site-controls'

/**
 * The return charge kept back from a refund of this order. None once the shopper withdrew from the purchase (a row in
 * withdrawal_requests, which only stores in Europe have): every payment received goes back, as the withdrawal text
 * promises. A replacement counts a withdrawal from the order it replaced.
 */
export async function returnChargeFor(orderId?: string | null): Promise<number> {
  const charge = Math.max(0, Number((await getBusinessValues()).returnStandardCharge) || 0)
  if (!charge || !orderId) return charge
  const { queryOne } = await import('@/lib/shared/db')
  const withdrawn = await queryOne(
    `SELECT 1 FROM withdrawal_requests w
      WHERE w.order_id = $1 OR w.order_id = (SELECT o.original_order_id FROM orders o WHERE o.id = $1)
      LIMIT 1`,
    [orderId]
  )
  return withdrawn ? 0 : charge
}
