// @vitest-environment node
//
// DB-backed (jeffi_test): what the order page says "Process Refund" will do (refundPlan, lib/orders/unpaid) is what the
// return-review route then does, order by order, to the paisa: a part of an unpaid order waits for the payment, an
// unpaid order that all came back closes with nothing owed, a return charge that covers the amount keeps it, money that
// came in another way than through Razorpay goes back by hand, an order already refunded just closes.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../packages/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../packages/store-core/integration-tests/db/helpers'

const store = vi.hoisted(() => ({ charge: 0, razorpay: false }))
vi.mock('@/lib/catalog/site-controls', async orig => {
  const real = await orig<typeof import('@/lib/catalog/site-controls')>()
  return {
    ...real,
    getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), razorpayEnabled: store.razorpay }),
    getBusinessValues: async () => ({ ...(await real.getBusinessValues()), returnStandardCharge: store.charge }),
  }
})
vi.mock('@/lib/email', async orig => ({ ...(await orig<any>()), sendReturnStatusEmail: async () => {}, sendPaymentStatusUpdate: async () => {} }))
vi.mock('@/lib/google-ads/conversions/queue', () => ({ queueAdsConversion: async () => {} }))

describe.skipIf(!API_DB_ENABLED)('what Process Refund does, as the order page says it (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let review: typeof import('@storefront/app/api/(public)/orders/[id]/return-review/route')
  let refundPlan: typeof import('@/lib/orders/unpaid').refundPlan
  let sid = ''
  const tag = uniqueSuffix()
  const orderIds: string[] = []
  const productIds: string[] = []
  let n = 0

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id

  /** A received refund return of an order of `lines` ([quantity, price] each): `back` lines ([line, quantity]) came back. */
  const returned = async (o: { payment: string; lines: [number, number][]; back: [number, number][]; paidBy?: 'razorpay' | 'manual' }) => {
    const total = o.lines.reduce((s, [q, p]) => s + q * p, 0)
    const orderId = await insert(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount) VALUES ($1, 'return_received', $2, 'online', $3, $3)`,
      [`RFD-${tag}-${++n}`, o.payment, total]
    )
    orderIds.push(orderId)
    const lineIds: string[] = []
    for (const [quantity, price] of o.lines) {
      const productId = await insert(`INSERT INTO products (sku, name, slug, base_price) VALUES ($1, $1, $1, $2)`, [`rfd-${tag}-${++n}`, price])
      productIds.push(productId)
      lineIds.push(
        await insert(
          `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'Lamp', $3, $4, $5)`,
          [orderId, productId, quantity, price, quantity * price]
        )
      )
    }
    const requestId = await insert(`INSERT INTO return_requests (order_id, type, status, reason) VALUES ($1, 'refund', 'received', 'damaged')`, [orderId])
    const items: { refund_amount: number }[] = []
    for (const [line, quantity] of o.back) {
      const price = o.lines[line][1]
      await db.query(
        `INSERT INTO return_request_items (return_request_id, order_item_id, product_name, quantity, unit_price, refund_amount) VALUES ($1, $2, 'Lamp', $3, $4, $5)`,
        [requestId, lineIds[line], quantity, price, quantity * price]
      )
      items.push({ refund_amount: quantity * price })
    }
    if (o.paidBy) {
      await db.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status) VALUES ($1, 'upi', $2, $3, $4, 'completed')`,
        [orderId, o.paidBy, o.paidBy === 'razorpay' ? `pay_${tag}_${n}` : null, total]
      )
    }
    return { orderId, request: { id: requestId, type: 'refund', status: 'received', items } }
  }

  /** The plan the order page shows, then what processing the return answered. */
  const planThenProcess = async (r: Awaited<ReturnType<typeof returned>>) => {
    const order = (await db.queryOne<any>(`SELECT id, total_amount, currency, payment_status, original_order_id FROM orders WHERE id = $1`, [r.orderId]))!
    const plan = await refundPlan(order, r.request, store.razorpay)
    const req = await apiRequest('POST', `http://localhost/api/orders/${r.orderId}/return-review`, { sid, body: { action: 'process', restock: false } })
    const res = await review.POST(req, { params: Promise.resolve({ id: r.orderId }) })
    return { plan, status: res.status, body: await res.json() }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    review = await import('@storefront/app/api/(public)/orders/[id]/return-review/route')
    refundPlan = (await import('@/lib/orders/unpaid')).refundPlan
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['orders:write'], 'manager'))
  })
  beforeEach(() => {
    store.charge = 0
    store.razorpay = false
  })
  afterAll(async () => {
    const remove = (table: string, column: string, ids: string[]) =>
      db.query(`DELETE FROM ${table} WHERE ${column} = ANY($1::uuid[])`, [ids]).catch(() => {})
    await remove('return_requests', 'order_id', orderIds)
    await remove('payments', 'order_id', orderIds)
    await remove('orders', 'id', orderIds)
    await remove('products', 'id', productIds)
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('a part of an unpaid order waits for the payment, the charge already taken off', async () => {
    store.charge = 100
    const { plan, status, body } = await planThenProcess(await returned({ payment: 'unpaid', lines: [[1, 450.5], [1, 800]], back: [[0, 1]] }))
    expect(plan).toEqual({ kind: 'unpaid_part', amount: 350.5 })
    expect([status, body.code, body.amount]).toEqual([409, 'unpaid_part', 350.5])
  })

  it('an unpaid order that all came back closes with nothing owed', async () => {
    const { plan, status, body } = await planThenProcess(await returned({ payment: 'unpaid', lines: [[2, 99.99]], back: [[0, 2]] }))
    expect(plan).toEqual({ kind: 'nothing_paid' })
    expect([status, body.nothingPaid]).toEqual([200, true])
  })

  it('money paid another way goes back by hand, less the charge, to the paisa', async () => {
    store.charge = 100
    const { plan, status, body } = await planThenProcess(await returned({ payment: 'paid', lines: [[1, 1318.77], [1, 50]], back: [[0, 1]], paidBy: 'manual' }))
    expect(plan).toEqual({ kind: 'by_hand', net: 1218.77, gross: 1318.77, charge: 100 })
    expect([status, body.refunded, body.grossRefund, body.charge, body.netRefund]).toEqual([200, false, 1318.77, 100, 1218.77])
  })

  it('cash on delivery collected goes back by hand too, and so does a paid order Razorpay never took', async () => {
    let r = await planThenProcess(await returned({ payment: 'cod_collected', lines: [[1, 640]], back: [[0, 1]] }))
    expect(r.plan).toEqual({ kind: 'by_hand', net: 640, gross: 640, charge: 0 })
    expect([r.status, r.body.refunded, r.body.netRefund]).toEqual([200, false, 640])
    store.razorpay = true
    r = await planThenProcess(await returned({ payment: 'paid', lines: [[1, 640]], back: [[0, 1]], paidBy: 'manual' }))
    expect(r.plan).toEqual({ kind: 'by_hand', net: 640, gross: 640, charge: 0 })
    expect([r.status, r.body.refunded, r.body.netRefund]).toEqual([200, false, 640])
  })

  it('a return charge that covers what came back keeps it, and nothing goes back', async () => {
    store.charge = 100
    const { plan, status, body } = await planThenProcess(await returned({ payment: 'paid', lines: [[1, 80], [1, 500]], back: [[0, 1]], paidBy: 'manual' }))
    expect(plan).toEqual({ kind: 'charge_covers', charge: 80, gross: 80 })
    expect([status, body.netRefund, body.charge, body.grossRefund]).toEqual([200, 0, 80, 80])
  })

  it('an order already refunded just closes', async () => {
    const { plan, status, body } = await planThenProcess(await returned({ payment: 'refunded', lines: [[1, 75]], back: [[0, 1]] }))
    expect(plan).toEqual({ kind: 'recorded' })
    expect([status, body.refunded]).toEqual([200, true])
  })

  it('names Razorpay only for a paid order with a Razorpay payment while Razorpay is on', async () => {
    const order = async (r: Awaited<ReturnType<typeof returned>>) =>
      (await db.queryOne<any>(`SELECT id, total_amount, currency, payment_status, original_order_id FROM orders WHERE id = $1`, [r.orderId]))!
    const viaRazorpay = await returned({ payment: 'paid', lines: [[1, 999.99]], back: [[0, 1]], paidBy: 'razorpay' })
    expect(await refundPlan(await order(viaRazorpay), viaRazorpay.request, true)).toEqual({ kind: 'gateway', net: 999.99, gross: 999.99, charge: 0 })
    expect(await refundPlan(await order(viaRazorpay), viaRazorpay.request, false)).toEqual({ kind: 'by_hand', net: 999.99, gross: 999.99, charge: 0 })
  })
})
