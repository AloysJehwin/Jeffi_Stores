import 'server-only'
import type { PoolClient } from 'pg'
import { query, queryOne, withTransaction } from '@/lib/shared/db'
import { commitDraftFromCapture, type Store } from '@/lib/payments/capture'
import { BankProofError } from './proofs'

/**
 * Marks an order as waiting for a Razorpay bank transfer. The payments row is how the webhook finds it, and
 * payment_status 'pending' keeps the unpaid-order auto-cancel off it: a NEFT can take hours.
 */
export async function holdForRazorpayTransfer(client: PoolClient, order: { id: string; total_amount: string }, razorpayOrderId: string) {
  await client.query(`UPDATE orders SET payment_status = 'pending', updated_at = NOW() WHERE id = $1 AND payment_status IN ('unpaid', 'failed')`, [order.id])
  const upd = await client.query(
    `UPDATE payments SET payment_method = 'bank_transfer', gateway_method = 'bank_transfer', status = 'pending', updated_at = NOW()
      WHERE order_id = $1 AND transaction_id = $2 AND payment_gateway = 'razorpay' AND status IN ('pending', 'failed')`,
    [order.id, razorpayOrderId]
  )
  if (upd.rowCount) return
  await client.query(
    `INSERT INTO payments (order_id, payment_method, payment_gateway, gateway_method, transaction_id, amount, status, gateway_response)
     VALUES ($1, 'bank_transfer', 'razorpay', 'bank_transfer', $2, $3, 'pending', $4) ON CONFLICT (transaction_id) DO NOTHING`,
    [order.id, razorpayOrderId, order.total_amount, JSON.stringify({ razorpay_order_id: razorpayOrderId })]
  )
}

/** The customer chose bank transfer inside Razorpay Checkout: the order exists from now, unpaid. */
export async function placeRazorpayBankOrder(input: {
  userId: string
  isBusiness: boolean
  razorpayOrderId: string
  draftToken?: string | null
  orderId?: string | null
  store: Store
}): Promise<{ orderId: string }> {
  const { userId, razorpayOrderId } = input
  if (input.orderId) return holdExisting(input.orderId, input)

  const intent = await queryOne<{ amount_paise: number; draft_token: string; user_id: string }>(
    `SELECT amount_paise, draft_token, user_id FROM pending_payment_intents WHERE razorpay_order_id = $1`,
    [razorpayOrderId]
  )
  if (!intent || intent.user_id !== userId || intent.draft_token !== input.draftToken) throw new BankProofError('orderNotFound', 404)

  const result = await commitDraftFromCapture(
    razorpayOrderId,
    { id: razorpayOrderId, amount: intent.amount_paise, method: 'bank_transfer' },
    input.store,
    { via: 'Razorpay bank transfer', paid: false, inTransaction: (client, order) => holdForRazorpayTransfer(client, order, razorpayOrderId) }
  )
  if (result.status === 'committed') return { orderId: result.order.id }
  if (result.status === 'not_claimed') {
    const existing = await queryOne<{ order_id: string }>(
      `SELECT p.order_id FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE p.gateway_response->>'razorpay_order_id' = $1 AND o.user_id = $2 LIMIT 1`,
      [razorpayOrderId, userId]
    )
    if (existing) return { orderId: existing.order_id }
  } else {
    // Hand the checkout back, so the webhook can still act on the money.
    await query(`UPDATE pending_payment_intents SET committed = false WHERE razorpay_order_id = $1`, [razorpayOrderId])
  }
  throw new BankProofError('failed', 409)
}

async function holdExisting(orderId: string, input: { userId: string; isBusiness: boolean; razorpayOrderId: string }): Promise<{ orderId: string }> {
  const buyer = input.isBusiness
    ? await queryOne<{ email: string; phone: string | null }>('SELECT email, phone FROM users WHERE id = $1', [input.userId])
    : null
  const order = await queryOne<{ id: string; total_amount: string; payment_status: string; status: string }>(
    `SELECT id, total_amount, payment_status, status FROM orders
      WHERE id = $1 AND (user_id = $2 OR (source = 'business' AND (customer_email = $3 OR ($4::text IS NOT NULL AND customer_phone = $4))))`,
    [orderId, input.userId, buyer?.email ?? null, buyer?.phone ?? null]
  )
  // create-order recorded the Razorpay order against this order; any other id is not ours to hold.
  const row = order
    ? await queryOne<{ id: string }>(
        `SELECT id FROM payments WHERE order_id = $1 AND transaction_id = $2 AND payment_gateway = 'razorpay' AND status IN ('pending', 'failed')`,
        [orderId, input.razorpayOrderId]
      )
    : null
  if (!order || !row) throw new BankProofError('orderNotFound', 404)
  if (order.status === 'cancelled') throw new BankProofError('cancelled', 409)
  if (order.payment_status === 'paid') throw new BankProofError('alreadyPaid', 409)
  await withTransaction(client => holdForRazorpayTransfer(client, order, input.razorpayOrderId))
  return { orderId }
}
