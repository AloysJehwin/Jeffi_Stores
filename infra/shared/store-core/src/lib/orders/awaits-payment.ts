import { ORDER_PAID } from '@/lib/gst/invoice-set'

// Orders to be paid in advance: by bank transfer or one of the store's own methods, whose payment staff approve. Until
// they do, such an order isn't packed, isn't "to ship" and doesn't go on to processing by itself.

/** SQL: order `o` still waits for its payment. */
export const awaitsPayment = (o = 'o') => `(${o}.payment_mode IN ('bank_transfer', 'manual_method') AND (${ORDER_PAID(o)}) IS NOT TRUE)`

/** An order that goes out unpaid, on credit. Cash on delivery isn't meant: the courier collects it. */
export const leavesUnpaid = (o: { payment_mode?: string | null; payment_status?: string | null }) =>
  o.payment_mode !== 'cod' && ['unpaid', 'pending', 'failed'].includes(o.payment_status ?? 'unpaid')

/** Staff set order `o` to paid by hand: one to be paid in advance goes on now, as when they approve its proof. */
export async function afterPaidByHand(orderId: string, o: { status: string; payment_mode?: string | null }): Promise<void> {
  if (o.payment_mode !== 'bank_transfer' && o.payment_mode !== 'manual_method') return
  const { afterOrderPlaced, afterProcessing } = await import('@/lib/orders/placement')
  if (o.status === 'confirmed') await afterOrderPlaced(orderId)
  else if (o.status === 'processing') await afterProcessing(orderId)
}
