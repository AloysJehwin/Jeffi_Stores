// Order and payment status rules. PATCH /api/orders/[id] enforces them; the payment-status route
// and the admin agent validate against the same tables. Client-safe (no DB).

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'out_for_delivery',
  'delivered',
  'granted',
  'cancel_requested',
  'cancel_rejected',
  'cancelled',
  'return_requested',
  'return_approved',
  'return_received',
  'return_rejected',
  'returned',
]

export const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'cancel_requested', 'cancelled'],
  confirmed: ['processing', 'cancel_requested', 'cancelled'],
  processing: ['shipped', 'cancel_requested'],
  shipped: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
  delivered: ['return_requested'],
  // Digital fulfilment: set by the payment paths, never by hand; nothing follows it.
  granted: [],
  cancel_requested: ['cancelled', 'cancel_rejected'],
  // A refused cancellation goes on with the order; processing takes no stock twice and books no second shipment.
  cancel_rejected: ['processing'],
  cancelled: [],
  return_requested: ['return_approved', 'return_rejected'],
  return_approved: ['return_received'],
  return_received: ['returned'],
  // A refused return leaves the goods with the customer: they may ask again within the days to return.
  return_rejected: ['return_requested'],
  returned: [],
}

// A refused cancellation or return is no end: the order goes on and its payment can still come in.
export const TERMINAL_ORDER_STATUSES = ['cancelled', 'returned']

export const PAYMENT_STATUSES = ['pending', 'unpaid', 'paid', 'failed', 'refunded', 'cod_pending', 'cod_collected']

// A hand-made payment change without an override (the orders UI offers the same moves).
export const PAYMENT_STATUS_TRANSITIONS: Record<string, string[]> = {
  pending: ['paid', 'failed'],
  unpaid: ['paid', 'failed'],
  partial: ['paid'],
  paid: ['refunded'],
  failed: ['paid', 'pending'],
  refunded: [],
  cod_pending: ['cod_collected', 'failed'],
  cod_collected: ['paid', 'refunded'],
}

// Payment statuses that fit each order status. A partly paid order moves on as an unpaid one does.
export const PAYMENT_ALLOWED_FOR_STATUS: Record<string, string[]> = {
  // paid: a paid order waits here when Site Controls' status of a new order is Pending.
  pending: ['pending', 'unpaid', 'partial', 'cod_pending', 'paid', 'failed'],
  confirmed: ['pending', 'unpaid', 'partial', 'cod_pending', 'paid', 'failed'],
  // pending: a bank transfer order can be worked on while its proof is checked.
  processing: ['paid', 'pending', 'unpaid', 'partial', 'cod_pending'],
  // unpaid: an order on credit is shipped and delivered before it is paid.
  shipped: ['paid', 'cod_pending', 'cod_collected', 'unpaid', 'partial'],
  out_for_delivery: ['paid', 'cod_pending', 'cod_collected', 'unpaid', 'partial'],
  delivered: ['paid', 'cod_collected', 'unpaid', 'partial'],
  return_rejected: ['paid', 'cod_collected', 'unpaid', 'partial'],
  granted: ['paid', 'refunded'],
  cancel_requested: ['pending', 'unpaid', 'partial', 'cod_pending', 'paid', 'failed'],
  cancel_rejected: ['pending', 'unpaid', 'partial', 'cod_pending', 'paid', 'failed'],
  cancelled: ['paid', 'pending', 'unpaid', 'partial', 'failed', 'refunded'],
}

// A step that says money came in or went back is never taken by itself.
const MONEY_MOVED = ['paid', 'cod_collected', 'refunded']

/** The payment status an order takes along to `status`: its own where it fits, else the first step that moves no money
 *  (the courier took a COD order's cash at the door). Null: the payment has to be settled first. */
export function paymentForStatus(payment: string, status: string): string | null {
  const allowed = PAYMENT_ALLOWED_FOR_STATUS[status] ?? []
  if (allowed.includes(payment)) return payment
  if (status === 'delivered' && payment === 'cod_pending') return 'cod_collected'
  return (PAYMENT_STATUS_TRANSITIONS[payment] ?? []).find(p => allowed.includes(p) && !MONEY_MOVED.includes(p)) ?? null
}

/** A terminal order can only change through an override. */
export function orderLockedError(current: string): string | null {
  return TERMINAL_ORDER_STATUSES.includes(current) ? `Orders with status '${current}' cannot be modified` : null
}

/** Why `from → to` breaks the normal flow, or null (a same-status write is not a change). */
export function orderTransitionError(from: string, to: string): string | null {
  if (to === from) return null
  return (ORDER_STATUS_TRANSITIONS[from] ?? []).includes(to) ? null : `Cannot transition order from '${from}' to '${to}'`
}

/** The checks PATCH /api/orders/[id] applies to payment_status. */
export function paymentStatusError(
  from: string,
  to: string,
  override: boolean,
  allowed: readonly string[] = PAYMENT_STATUSES
): string | null {
  if (!allowed.includes(to)) return `Invalid payment status: ${to}`
  if (!override && from === 'paid' && to === 'pending') return 'Paid orders cannot revert to pending. Use refunded instead.'
  return null
}

export const REFUND_NEEDS_REFUND =
  'An order is marked refunded by the refund flow, which records how the money went back. Use the refund instead of setting the status.'

/** A hand-made payment change (no order-status move): the PATCH checks, the transition table and no bare "refunded". */
export function manualPaymentStatusError(
  from: string,
  to: string,
  override: boolean,
  allowed: readonly string[] = PAYMENT_STATUSES
): string | null {
  const base = paymentStatusError(from, to, override, allowed)
  if (base || override || to === from) return base
  if (to === 'refunded') return REFUND_NEEDS_REFUND
  return (PAYMENT_STATUS_TRANSITIONS[from] ?? []).includes(to) ? null : `Cannot move payment from '${from}' to '${to}'`
}
