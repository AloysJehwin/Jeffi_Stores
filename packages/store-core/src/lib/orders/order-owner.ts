import { queryOne } from '@/lib/shared/db'

// Who may answer for an order as its customer is who can open it (GET /api/orders/[id]): its own account, and a business
// buyer also a business order made out to their email or phone. An order without an account is answered by reply.
export async function canAnswerForOrder(orderId: string, userId: string, business: boolean): Promise<boolean> {
  const row = await queryOne(
    `SELECT 1 FROM orders o
      WHERE o.id = $1 AND o.status != 'draft' AND (o.user_id = $2 OR ($3::boolean AND o.source = 'business' AND EXISTS (
        SELECT 1 FROM users u WHERE u.id = $2 AND (o.customer_email = u.email OR (NULLIF(u.phone, '') IS NOT NULL AND o.customer_phone = u.phone))
      )))`,
    [orderId, userId, business]
  )
  return !!row
}
