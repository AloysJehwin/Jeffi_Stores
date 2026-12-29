import { ownOrderSql } from '@jeffi/api-contracts'
import { queryOne } from '@/lib/shared/db'

/** Asked from the business portal, which also has the business orders made out to the buyer (see ownOrderSql). */
export const fromPortal = (user: { isBusiness?: boolean }, request: { headers: { get(name: string): string | null } }): boolean =>
  user.isBusiness === true || request.headers.get('x-auth-portal') === 'business'

// Who may answer for an order as its customer is who can open it (GET /api/orders/[id]).
export async function canAnswerForOrder(orderId: string, userId: string, business: boolean): Promise<boolean> {
  return !!(await queryOne(`SELECT 1 FROM orders o WHERE o.id = $1 AND ${ownOrderSql('o', '$2', business)}`, [orderId, userId]))
}
