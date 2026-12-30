// @vitest-environment node
//
// DB-backed (jeffi_test): a payment link, the QR on an invoice, or a payment window (opened more than once, too) that is
// paid pays its order and is recorded as its payment. The store is the platform's own, so nothing is booked with Razorpay; what follows a paid order is left out.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

vi.mock('@/lib/whatsapp/paid', () => ({ afterOrderPaid: async () => {} }))
vi.mock('@/lib/orders/placement', async orig => ({ ...(await orig<object>()), afterOrderPlaced: async () => {} }))

describe.skipIf(!API_DB_ENABLED)('payment links and invoice QRs (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  const orders: string[] = []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })
  afterAll(async () => {
    await db.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [orders])
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orders])
    await endPool()
  })

  it.each([
    ['link', 'payment_link_id', 'razorpay_link', 'razorpay'],
    ['QR', 'razorpay_qr_id', 'razorpay_qr', 'upi'],
  ])('a paid %s pays its order and stands as its payment, once', async (kind, column, gateway, method) => {
    const { applyLinkPayment, applyQrPayment } = await import('@/lib/payments/capture')
    const ref = `${kind}_${tag}`
    const { id } = (await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, status, payment_status, source, payment_mode, subtotal, total_amount, ${column})
       VALUES ($1, 'confirmed', 'unpaid', 'offline', 'credit', 590, 590, $2) RETURNING id`,
      [ref, ref]
    ))!
    orders.push(id)
    const apply = () => (kind === 'link' ? applyLinkPayment : applyQrPayment)({ id: ref }, { id: `pay_${ref}`, amount: 59000, status: 'captured' }, null)
    expect(await apply()).toBe('paid')
    expect(await apply()).toBe('already_paid')
    expect(await db.queryOne(`SELECT payment_status, paid_at IS NOT NULL AS has_day FROM orders WHERE id = $1`, [id])).toEqual({ payment_status: 'paid', has_day: true })
    expect(await db.queryMany(`SELECT payment_method, payment_gateway, transaction_id, amount::float AS amount, status FROM payments WHERE order_id = $1`, [id])).toEqual([
      { payment_method: method, payment_gateway: gateway, transaction_id: `pay_${ref}`, amount: 590, status: 'completed' },
    ])
  })

  it('stands at what came in when the order changed after the link went out', async () => {
    const { applyLinkPayment, applyQrPayment } = await import('@/lib/payments/capture')
    const { externalRefundCeiling } = await import('@/lib/payments/refund')
    for (const [apply, column] of [[applyLinkPayment, 'payment_link_id'], [applyQrPayment, 'razorpay_qr_id']] as const) {
      const ref = `changed_${column}_${tag}`
      const { id } = (await db.queryOne<{ id: string }>(
        `INSERT INTO orders (order_number, status, payment_status, source, payment_mode, subtotal, total_amount, ${column})
         VALUES ($1, 'confirmed', 'unpaid', 'offline', 'credit', 708, 708, $2) RETURNING id`,
        [ref, ref]
      ))!
      orders.push(id)
      expect(await apply({ id: ref }, { id: `pay_${ref}`, amount: 59000, status: 'captured' }, null)).toBe('paid')
      expect(await db.queryOne(`SELECT amount::float AS amount, status FROM payments WHERE order_id = $1`, [id])).toEqual({ amount: 590, status: 'completed' })
      expect(await externalRefundCeiling(id)).toBe(590)
    }
  })

  it.each([1, 2])('pays an order whose payment window was opened twice, by the payment of window %s', async paidIn => {
    const { applyCapturedPayment } = await import('@/lib/payments/capture')
    const ref = `twice_${paidIn}_${tag}`
    const { id } = (await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount) VALUES ($1, 'confirmed', 'unpaid', 'online', 590, 590) RETURNING id`,
      [ref]
    ))!
    orders.push(id)
    for (const n of [1, 2])
      await db.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response, created_at)
         VALUES ($1, 'razorpay', 'razorpay', $2, 590, 'pending', $3, NOW() - make_interval(hours => $4))`,
        [id, `order_${ref}_${n}`, JSON.stringify({ razorpay_order_id: `order_${ref}_${n}` }), 3 - n]
      )
    expect(await applyCapturedPayment({ id: `pay_${ref}`, order_id: `order_${ref}_${paidIn}`, amount: 59000, status: 'captured' }, null)).toBe('paid')
    expect(await db.queryOne(`SELECT payment_status FROM orders WHERE id = $1`, [id])).toEqual({ payment_status: 'paid' })
    expect(await db.queryMany(`SELECT transaction_id, status FROM payments WHERE order_id = $1 ORDER BY status`, [id])).toEqual([
      { transaction_id: `pay_${ref}`, status: 'completed' },
      { transaction_id: `order_${ref}_${3 - paidIn}`, status: 'pending' },
    ])
  })
})
