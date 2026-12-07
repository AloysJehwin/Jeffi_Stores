import 'server-only'
import type { PoolClient } from 'pg'

/** The pending payment a bank transfer order waits on; approving a proof completes it. */
export async function recordBankPayment(client: PoolClient, order: { id: string; order_number: string; total_amount: string | number }): Promise<void> {
  await client.query(
    `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status)
     VALUES ($1, 'bank_transfer', 'bank_transfer', $2, $3, 'pending')`,
    [order.id, `BANK-${order.order_number}`, order.total_amount]
  )
}
