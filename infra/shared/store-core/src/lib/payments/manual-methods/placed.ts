import 'server-only'
import type { PoolClient } from 'pg'
import { MANUAL_MODE, type PublicManualMethod } from './catalog'
import { orderCurrencySql } from '@/lib/orders/store-money'

/** The pending payment a manual-method order waits on; it keeps the method as the shopper saw it at checkout. */
export async function recordManualPayment(
  client: PoolClient,
  order: { id: string; order_number: string; total_amount: string | number },
  method: PublicManualMethod
): Promise<void> {
  await client.query(
    `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, currency)
     VALUES ($1, $2, $2, $3, $4, 'pending', $5, ${orderCurrencySql('$1')})`,
    [order.id, MANUAL_MODE, `MANUAL-${order.order_number}`, order.total_amount, JSON.stringify({ method })]
  )
}
