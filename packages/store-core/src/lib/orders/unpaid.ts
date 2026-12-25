// Whether an order's money came in, for returns: a replacement's money sits on the order it replaced.

/** The money came in or went back: paid, cash on delivery collected, refunded. Anything else, 'cod_pending' included, is not paid. */
export const PAID_STATUSES = ['paid', 'cod_collected', 'refunded']

export const isPaid = (status: unknown): boolean => PAID_STATUSES.includes(String(status))

/** Said when part of an order that isn't paid comes back for a refund: the return waits until the order is paid. */
export const UNPAID_PART =
  "This order isn't paid yet. When the customer has paid, mark the order paid and finish the return here, then record what came back as refunded."

/** The payment status that counts for an order: a replacement's is that of the order it replaced. */
export async function payingStatus(o: { payment_status?: string | null; original_order_id?: string | null }): Promise<string> {
  if (!o.original_order_id) return String(o.payment_status ?? '')
  const { queryOne } = await import('@/lib/shared/db')
  const paying = await queryOne<{ payment_status: string }>(`SELECT payment_status FROM orders WHERE id = $1`, [o.original_order_id])
  return String(paying?.payment_status ?? '')
}

/** This refund request, with the refund returns completed before it, brings back every line of the order in full. */
export async function everythingBack(orderId: string, requestId: string): Promise<boolean> {
  const { queryOne } = await import('@/lib/shared/db')
  const r = await queryOne<{ all_back: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1 FROM order_items oi
        WHERE oi.order_id = $1
          AND COALESCE((SELECT SUM(ri.quantity) FROM return_request_items ri JOIN return_requests rr ON rr.id = ri.return_request_id
                         WHERE ri.order_item_id = oi.id AND rr.type = 'refund' AND (rr.id = $2 OR rr.status = 'completed')), 0) < oi.quantity - 0.0001
     ) AS all_back`,
    [orderId, requestId]
  )
  return !!r?.all_back
}
