// Which of a customer's orders count: one rule for the CRM, the customers list, page, filters, segments and exports, and
// for the audiences made of them.

/** Money the store has from order `o`: paid or cash collected, not cancelled, not returned, no draft. A part refund isn't taken off. */
export const realized = (o = 'o') =>
  `${o}.payment_status IN ('paid', 'cod_collected') AND ${o}.status NOT IN ('cancelled', 'returned', 'draft')`

/** The orders counted beside that sum: all but cancelled ones and drafts. */
export const placed = (o = 'o') => `${o}.status NOT IN ('cancelled', 'draft')`

/** Orders `o` added up per customer: order_count and last_order_at over the placed ones, paid_orders and lifetime_value over the realized ones. */
export const customerTotals = (o = 'o') => `COUNT(*) FILTER (WHERE ${placed(o)}) AS order_count,
  MAX(${o}.created_at) FILTER (WHERE ${placed(o)}) AS last_order_at,
  COUNT(*) FILTER (WHERE ${realized(o)}) AS paid_orders,
  COALESCE(SUM(${o}.total_amount) FILTER (WHERE ${realized(o)}), 0) AS lifetime_value`
