// The payment an order still waits for, in SQL for the store apps and the document service: both change orders nobody has
// paid yet.

/**
 * $1 the order, its new total written: the transfer its customer has yet to make (to the bank, or by one of the store's own
 * methods) is for what the order costs now. A gateway's session keeps the amount it was opened with.
 */
export const OPEN_PAYMENT_FOLLOWS = `UPDATE payments p SET amount = o.total_amount, updated_at = NOW()
   FROM orders o
  WHERE o.id = $1 AND p.order_id = o.id AND p.status = 'pending' AND p.payment_gateway IN ('bank_transfer', 'manual_method')
    AND p.amount <> o.total_amount AND o.payment_status NOT IN ('paid', 'cod_collected', 'refunded', 'partially_refunded')`
