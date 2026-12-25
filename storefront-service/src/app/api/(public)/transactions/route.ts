import { NextRequest, NextResponse } from 'next/server'
import { queryMany, queryCount } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { withApiErrors } from '@storefront/lib/api-messages'

const PAGE_SIZE = 10

// A payment's partial refunds (a change's refund, a returned line) as rows of their own while the payment stands; one
// refunded in full shows as refunded itself. A refund recorded another way keeps its staff reference to itself.
const ROWS = `WITH mine AS (
    SELECT p.id, p.transaction_id, p.payment_method, p.payment_gateway, p.amount, p.status, p.created_at, p.updated_at,
           p.gateway_response AS gw, o.id AS order_id, o.order_number
      FROM payments p JOIN orders o ON p.order_id = o.id WHERE o.user_id = $1
  ), all_rows AS (
    SELECT id::text AS id, transaction_id, payment_method, payment_gateway, amount, status, created_at, updated_at, order_id, order_number,
           false AS refund
      FROM mine
    UNION ALL
    SELECT m.id::text || ':r' || r.n, CASE WHEN r.e->>'id' LIKE 'ext\\_%' THEN NULL ELSE r.e->>'id' END, m.payment_method, m.payment_gateway,
           (r.e->>'amount')::numeric, 'refunded', COALESCE((r.e->>'at')::timestamptz, m.updated_at), COALESCE((r.e->>'at')::timestamptz, m.updated_at),
           m.order_id, m.order_number, true
      FROM mine m
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.gw->'partial_refunds') = 'array' THEN m.gw->'partial_refunds' ELSE '[]'::jsonb END)
        WITH ORDINALITY AS r(e, n)
     WHERE m.status = 'completed' AND (r.e->>'amount')::numeric > 0
    UNION ALL
    SELECT m.id::text || ':v', m.gw->'variantChangeRefund'->>'id', m.payment_method, m.payment_gateway,
           (m.gw->'variantChangeRefund'->>'amount')::numeric / 100, 'refunded', m.updated_at, m.updated_at, m.order_id, m.order_number, true
      FROM mine m
     WHERE m.status = 'completed' AND m.gw->'variantChangeRefund'->>'amount' ~ '^[0-9]+$'
  )`

async function get(request: NextRequest) {
  try {
    const user = await authenticateUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const userId = user.userId

    const { searchParams } = new URL(request.url)
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10))
    const limit = PAGE_SIZE
    const offset = (page - 1) * limit

    const [transactions, total] = await Promise.all([
      queryMany(`${ROWS} SELECT * FROM all_rows ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, [userId, limit, offset]),
      queryCount(`${ROWS} SELECT COUNT(*) FROM all_rows`, [userId]),
    ])

    return NextResponse.json({
      transactions: (transactions || []).map((t: any) => ({
        id: t.id,
        transactionId: t.transaction_id,
        paymentMethod: t.payment_method,
        paymentGateway: t.payment_gateway,
        amount: parseFloat(t.amount),
        status: t.status,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
        orderId: t.order_id,
        orderNumber: t.order_number,
        ...(t.refund ? { refund: true } : {}),
      })),
      total,
      page,
      pageSize: PAGE_SIZE,
    })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export const GET = withApiErrors(get)
