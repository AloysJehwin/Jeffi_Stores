import { NextRequest, NextResponse } from 'next/server'
import { ownOrderSql } from '@jeffi/api-contracts'
import { queryMany, queryCount } from '@/lib/shared/db'
import { authenticateAnyUser as authenticateUser } from '@/lib/auth/jwt'
import { moneyBack } from '@/lib/finance/money-back'
import { paidWithoutPayment } from '@/lib/finance/money-in'
import { fromPortal } from '@/lib/orders/order-owner'
import { withApiErrors } from '@storefront/lib/api-messages'

const PAGE_SIZE = 10

// The payments of the shopper's own orders ("My Orders" asks the same). What went back on a payment (a change's refund, a
// returned line) as rows of their own while part of it stays with the store, also when the payment is closed; one refunded
// in full shows as refunded itself. A refund recorded another way keeps its staff reference to itself. An order paid
// without a payment of ours (set to paid by staff, cash at the door) has a row all the same, instead of one still waiting.
const rowsOf = (own: string) => `WITH hand AS (${paidWithoutPayment(own)}
  ), mine AS (
    SELECT p.id, p.transaction_id, p.payment_method, p.payment_gateway, p.amount, p.status, p.created_at, p.updated_at,
           o.id AS order_id, o.order_number
      FROM payments p JOIN orders o ON p.order_id = o.id
     WHERE ${own} AND NOT (p.status = 'pending' AND EXISTS (SELECT 1 FROM hand h WHERE h.order_id = o.id))
  ), back AS (
    SELECT mb.payment_id, mb.amount, mb.at, mb.ref, ROW_NUMBER() OVER (PARTITION BY mb.payment_id ORDER BY mb.at, mb.ref, mb.amount) AS n
      FROM (SELECT DISTINCT order_id FROM mine) mo CROSS JOIN LATERAL (${moneyBack('mo.order_id')}) mb
     WHERE mb.payment_id IS NOT NULL
  ), paid AS (
    SELECT m.*, m.status = 'refunded' AND COALESCE((SELECT SUM(b.amount) FROM back b WHERE b.payment_id = m.id), 0) >= m.amount - 0.01 AS whole
      FROM mine m
  ), all_rows AS (
    SELECT id::text AS id, transaction_id, payment_method, payment_gateway, amount,
           CASE WHEN status = 'refunded' AND NOT whole THEN 'completed' ELSE status END AS status, created_at, updated_at, order_id, order_number,
           false AS refund
      FROM paid
    UNION ALL
    SELECT m.id::text || ':r' || b.n, CASE WHEN b.ref LIKE 'ext\\_%' THEN NULL ELSE b.ref END, m.payment_method, m.payment_gateway,
           b.amount, 'refunded', b.at, b.at, m.order_id, m.order_number, true
      FROM paid m JOIN back b ON b.payment_id = m.id
     WHERE NOT m.whole
    UNION ALL
    SELECT 'order:' || h.order_id, NULL, h.method, NULL, h.amount, CASE WHEN h.refunded THEN 'refunded' ELSE 'completed' END, h.at, h.at, h.order_id, h.order_number, false
      FROM hand h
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

    const rows = rowsOf(ownOrderSql('o', '$1', fromPortal(user, request)))
    const [transactions, total] = await Promise.all([
      queryMany(`${rows} SELECT * FROM all_rows ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, [userId, limit, offset]),
      queryCount(`${rows} SELECT COUNT(*) FROM all_rows`, [userId]),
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
