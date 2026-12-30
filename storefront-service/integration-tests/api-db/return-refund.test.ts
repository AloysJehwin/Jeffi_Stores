// @vitest-environment node
//
// DB-backed (jeffi_test): what the order page says "Process Refund" will do (refundPlan, lib/orders/unpaid) is what the
// return-review route then does, order by order, to the paisa: a part of an unpaid order waits for the payment, an
// unpaid order that all came back closes with nothing owed, a return charge that covers the amount keeps it, money that
// came in another way than through Razorpay goes back by hand, an order already refunded just closes. In a store in Europe
// a withdrawal from the whole order gives back everything paid, the first delivery included (§ 357 BGB), the same sum on
// the order page, in the route, in the refund still owed and on the shopper's page; outside Europe nothing changes.
// There, in the 14 days, money back asked on the order page as a withdrawal needs no reason or photo and is kept and
// confirmed as the withdrawal page does, once.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const store = vi.hoisted(() => ({ charge: 0, razorpay: false, confirmations: [] as Array<{ to: string; items: string | null; order: string }> }))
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
vi.mock('@/lib/email/withdrawal', async orig => ({
  ...(await orig<any>()),
  sendWithdrawalConfirmation: async (m: { to: string; items: string | null; order: string }) => {
    store.confirmations.push(m)
  },
}))

describe.skipIf(!API_DB_ENABLED)('what Process Refund does, as the order page says it (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let review: typeof import('@storefront/app/api/(public)/orders/[id]/return-review/route')
  let refundPlan: typeof import('@/lib/orders/unpaid').refundPlan
  let refunds: typeof import('@/lib/payments/refund')
  let shop: typeof import('@storefront/app/api/(public)/orders/[id]/return/route')
  let invalidateRegion: () => void
  let sid = ''
  let shopperSid = ''
  const tag = uniqueSuffix()
  const orderIds: string[] = []
  const productIds: string[] = []
  let n = 0

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id

  type Order = {
    payment: string
    lines: [number, number][]
    back: [number, number][]
    paidBy?: 'razorpay' | 'manual'
    /** Delivery charged on top of the lines. */
    shipping?: number
    /** The shopper declared a withdrawal (the /withdrawal page's row). */
    withdrew?: boolean
    /** Went back on the order before its return was asked for. */
    refundedBefore?: number
    status?: string
  }
  /** An order of `lines` ([quantity, price] each), the shopper's; with `back`, a received refund return of those ([line, quantity]). */
  const returned = async (o: Order) => {
    const total = Math.round((o.lines.reduce((s, [q, p]) => s + q * p, 0) + (o.shipping ?? 0)) * 100) / 100
    const orderId = await insert(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, shipping_amount, total_amount, user_id, delivered_at)
       VALUES ($1, $2, $3, 'online', $4, $5, $6, $7, now() - interval '2 days')`,
      [`RFD-${tag}-${++n}`, o.status ?? 'return_received', o.payment, total - (o.shipping ?? 0), o.shipping ?? 0, total, FIXTURES.customerId]
    )
    orderIds.push(orderId)
    if (o.withdrew) {
      await db.query(
        `INSERT INTO withdrawal_requests (order_id, full_name, order_reference, email, locale) VALUES ($1, 'A. Kunde', $2, 'kunde@example.com', 'de')`,
        [orderId, `RFD-${tag}-${n}`]
      )
    }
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
    const requestId = o.back.length
      ? await insert(`INSERT INTO return_requests (order_id, user_id, type, status, reason) VALUES ($1, $2, 'refund', 'received', 'damaged')`, [orderId, FIXTURES.customerId])
      : ''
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
      const before = o.refundedBefore ? { partial_refunds: [{ id: `rfnd_${tag}_${n}`, amount: o.refundedBefore, purpose: 'goodwill', at: '2026-01-02T10:00:00Z' }] } : {}
      await db.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response) VALUES ($1, 'upi', $2, $3, $4, 'completed', $5)`,
        [orderId, o.paidBy, o.paidBy === 'razorpay' ? `pay_${tag}_${n}` : null, total, JSON.stringify(before)]
      )
    }
    return { orderId, request: { id: requestId, type: 'refund', status: 'received', items } }
  }
  /** Records `amount` going back on the order now, as "Refunded another way" does. */
  const refundNow = (orderId: string, amount: number) =>
    db.query(
      `UPDATE payments SET gateway_response = jsonb_set(COALESCE(gateway_response, '{}'::jsonb), '{partial_refunds}',
         COALESCE(gateway_response->'partial_refunds', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('id', $2::text, 'amount', $3::numeric, 'purpose', 'return', 'at', now())))
        WHERE order_id = $1`,
      [orderId, `rfnd_now_${tag}_${++n}`, amount]
    )
  const orderRow = async (id: string) =>
    (await db.queryOne<any>(`SELECT id, status, total_amount, currency, payment_status, original_order_id FROM orders WHERE id = $1`, [id]))!
  /** The order's last return with its lines, as the order page loads it. */
  const requestRow = async (orderId: string) =>
    (await db.queryOne<any>(
      `SELECT rr.id, rr.type, rr.status, rr.created_at,
              (SELECT json_agg(json_build_object('refund_amount', ri.refund_amount)) FROM return_request_items ri WHERE ri.return_request_id = rr.id) AS items
         FROM return_requests rr WHERE rr.order_id = $1 ORDER BY rr.created_at DESC LIMIT 1`,
      [orderId]
    ))!
  /** What the shopper's order page reads about its return. */
  const shopReturn = async (orderId: string) => {
    const res = await shop.GET(await apiRequest('GET', `http://localhost/api/orders/${orderId}/return`, { sid: shopperSid }), { params: Promise.resolve({ id: orderId }) })
    expect(res.status).toBe(200)
    return res.json()
  }
  /** The withdrawal (or the return charge) the staff's list of return requests names for an order's return. */
  const listed = async (orderId: string, what: 'withdrawal' | 'return_charge' = 'withdrawal') => {
    const { listReturnRequests } = await import('@/lib/admin/return-requests')
    const { order_number } = (await db.queryOne<any>(`SELECT order_number FROM orders WHERE id = $1`, [orderId]))!
    const { rows } = await listReturnRequests('refund', new URLSearchParams({ bucket: 'all', search: order_number }))
    return (rows as any[]).filter(r => r.order_id === orderId).map(r => r[what])
  }
  /** The shopper asks for a return on the order page: `back` as [line, quantity], every line in full when left out. */
  const askReturn = async (orderId: string, body: { type: string; reason: string; back?: [number, number][] }) => {
    const lines = await db.queryMany<{ id: string; quantity: string }>(`SELECT id, quantity FROM order_items WHERE order_id = $1 ORDER BY unit_price`, [orderId])
    const items = body.back ? body.back.map(([line, quantity]) => ({ order_item_id: lines[line].id, quantity })) : lines.map(l => ({ order_item_id: l.id, quantity: Number(l.quantity) }))
    const req = await apiRequest('POST', `http://localhost/api/orders/${orderId}/return`, { sid: shopperSid, body: { type: body.type, reason: body.reason, image_urls: [], items } })
    const res = await shop.POST(req, { params: Promise.resolve({ id: orderId }) })
    return { status: res.status, body: await res.json() }
  }
  const withdrawals = (orderId: string) =>
    db.queryMany<any>(`SELECT full_name, order_reference, items, email, locale, user_id::text AS user_id FROM withdrawal_requests WHERE order_id = $1`, [orderId])
  const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }
  /** Runs `fn` in a store in Germany; the store's own settings come back after. */
  const inGermany = async (fn: () => Promise<void>) => {
    const keys = Object.keys(GERMANY)
    const before = (await db.query(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [keys])).rows
    for (const [key, value] of Object.entries(GERMANY)) {
      await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
    }
    invalidateRegion()
    try {
      await fn()
    } finally {
      await db.query(`DELETE FROM site_settings WHERE key = ANY($1::text[])`, [keys])
      for (const r of before) await db.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [r.key, r.value])
      invalidateRegion()
    }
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
    refunds = await import('@/lib/payments/refund')
    shop = await import('@storefront/app/api/(public)/orders/[id]/return/route')
    invalidateRegion = (await import('@/lib/region/store-region-server')).invalidateStoreRegionCache
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['orders:write'], 'manager'))
    ;({ sid: shopperSid } = await makeCustomerSession(auth, FIXTURES.customerId))
  })
  beforeEach(() => {
    store.charge = 0
    store.razorpay = false
    store.confirmations = []
  })
  afterAll(async () => {
    const remove = (table: string, column: string, ids: string[]) =>
      db.query(`DELETE FROM ${table} WHERE ${column} = ANY($1::uuid[])`, [ids]).catch(() => {})
    await remove('return_requests', 'order_id', orderIds)
    await remove('withdrawal_requests', 'order_id', orderIds)
    await remove('payments', 'order_id', orderIds)
    await remove('orders', 'id', orderIds)
    await remove('products', 'id', productIds)
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'customer'`, [FIXTURES.customerId]).catch(() => {})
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
    const r = await returned({ payment: 'paid', lines: [[1, 1318.77], [1, 50]], back: [[0, 1]], paidBy: 'manual' })
    expect(await listed(r.orderId, 'return_charge')).toEqual([100])
    const { plan, status, body } = await planThenProcess(r)
    expect(plan).toEqual({ kind: 'by_hand', net: 1218.77, gross: 1318.77, charge: 100, delivery: 0 })
    expect([status, body.refunded, body.grossRefund, body.charge, body.netRefund]).toEqual([200, false, 1318.77, 100, 1218.77])
  })

  it('cash on delivery collected goes back by hand too, and so does a paid order Razorpay never took', async () => {
    let r = await planThenProcess(await returned({ payment: 'cod_collected', lines: [[1, 640]], back: [[0, 1]] }))
    expect(r.plan).toEqual({ kind: 'by_hand', net: 640, gross: 640, charge: 0, delivery: 0 })
    expect([r.status, r.body.refunded, r.body.netRefund]).toEqual([200, false, 640])
    store.razorpay = true
    r = await planThenProcess(await returned({ payment: 'paid', lines: [[1, 640]], back: [[0, 1]], paidBy: 'manual' }))
    expect(r.plan).toEqual({ kind: 'by_hand', net: 640, gross: 640, charge: 0, delivery: 0 })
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
    expect(await refundPlan(await order(viaRazorpay), viaRazorpay.request, true)).toEqual({ kind: 'gateway', net: 999.99, gross: 999.99, charge: 0, delivery: 0 })
    expect(await refundPlan(await order(viaRazorpay), viaRazorpay.request, false)).toEqual({ kind: 'by_hand', net: 999.99, gross: 999.99, charge: 0, delivery: 0 })
  })

  const BOTH: [number, number][] = [[0, 1], [1, 1]]
  const LAMPS: [number, number][] = [[1, 450], [1, 458.3]]

  it('after a withdrawal from the whole order everything paid goes back, the first delivery included, wherever it is worked out', async () => {
    store.charge = 10
    await inGermany(async () => {
      const r = await returned({ payment: 'paid', lines: LAMPS, back: BOTH, paidBy: 'manual', shipping: 4.9, withdrew: true })
      expect(await listed(r.orderId)).toEqual([{ amount: 913.2, delivery: 4.9 }])
      const { plan, status, body } = await planThenProcess(r)
      expect(plan).toEqual({ kind: 'by_hand', net: 913.2, gross: 913.2, charge: 0, delivery: 4.9 })
      expect([status, body.refunded, body.grossRefund, body.charge, body.netRefund]).toEqual([200, false, 913.2, 0, 913.2])
      // Returned with the refund owed: the "Refund pending" card, the card payments' refund and the shopper's page.
      const order = await orderRow(r.orderId)
      const request = await requestRow(r.orderId)
      expect(order.status).toBe('returned')
      expect(await refunds.wholeWithdrawal(order, request)).toEqual({ amount: 913.2, delivery: 4.9 })
      expect(await refunds.computeRefundableAmount(order, request)).toBe(913.2)
      const page = await shopReturn(r.orderId)
      expect([page.refundBreakdown, page.refundTotal]).toEqual([{ grossRefund: 913.2, charge: 0, netRefund: 913.2 }, 913.2])
      await refundNow(r.orderId, 913.2)
      expect(await refunds.computeRefundableAmount(order, request)).toBe(0)
      expect((await shopReturn(r.orderId)).refundTotal).toBe(913.2)
    })
  })

  it('a withdrawal from a part leaves the delivery out, and once refunded the shopper page names what really went back', async () => {
    store.charge = 10
    await inGermany(async () => {
      const r = await returned({ payment: 'paid', lines: LAMPS, back: [[0, 1]], paidBy: 'manual', shipping: 4.9, withdrew: true })
      expect(await listed(r.orderId)).toEqual([undefined])
      const { plan, body } = await planThenProcess(r)
      expect(plan).toEqual({ kind: 'by_hand', net: 450, gross: 450, charge: 0, delivery: 0 })
      expect([body.grossRefund, body.charge, body.netRefund]).toEqual([450, 0, 450])
      expect(await refunds.computeRefundableAmount(await orderRow(r.orderId), await requestRow(r.orderId))).toBe(450)
      expect((await shopReturn(r.orderId)).refundTotal).toBe(null)
      await refundNow(r.orderId, 454.9)
      expect((await shopReturn(r.orderId)).refundTotal).toBe(454.9)
    })
  })

  it('takes off what went back before the return, and without a withdrawal keeps the delivery out and the charge back', async () => {
    store.charge = 10
    await inGermany(async () => {
      const r = await returned({ payment: 'paid', lines: LAMPS, back: BOTH, paidBy: 'manual', shipping: 4.9, withdrew: true, refundedBefore: 13.2 })
      expect((await planThenProcess(r)).plan).toEqual({ kind: 'by_hand', net: 900, gross: 900, charge: 0, delivery: 4.9 })
      expect(await refunds.computeRefundableAmount(await orderRow(r.orderId), await requestRow(r.orderId))).toBe(900)
      const kept = await returned({ payment: 'paid', lines: LAMPS, back: BOTH, paidBy: 'manual', shipping: 4.9 })
      const { plan, body } = await planThenProcess(kept)
      expect(plan).toEqual({ kind: 'by_hand', net: 898.3, gross: 908.3, charge: 10, delivery: 0 })
      expect([body.grossRefund, body.charge, body.netRefund]).toEqual([908.3, 10, 898.3])
    })
  })

  it('the return form offers everything paid once every line goes back after a withdrawal on record', async () => {
    await inGermany(async () => {
      const withdrawn = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, withdrew: true, status: 'delivered', refundedBefore: 3.2 })
      expect((await shopReturn(withdrawn.orderId)).wholeRefund).toBe(910)
      const not = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, status: 'delivered' })
      expect((await shopReturn(not.orderId)).wholeRefund).toBe(null)
    })
  })

  it('after a refused return the shopper still reads why and may ask again in the days to return, in Europe also as a withdrawal', async () => {
    const limit = process.env.MONTHLY_RETURN_LIMIT
    process.env.MONTHLY_RETURN_LIMIT = '99' // the other cases' returns this month
    try {
      const r = await returned({ payment: 'unpaid', lines: LAMPS, back: [], status: 'delivered' })
      expect((await askReturn(r.orderId, { type: 'refund', reason: 'damaged', back: [[0, 1]] })).status).toBe(201)
      const why = 'Please add a photo of the damage and ask again.'
      const req = await apiRequest('POST', `http://localhost/api/orders/${r.orderId}/return-review`, { sid, body: { action: 'reject', adminNotes: why } })
      expect((await review.POST(req, { params: Promise.resolve({ id: r.orderId }) })).status).toBe(200)
      expect((await orderRow(r.orderId)).status).toBe('return_rejected')
      const form = await shopReturn(r.orderId)
      expect([form.returnRequest.status, form.returnRequest.admin_notes]).toEqual(['rejected', why])
      expect(form.returnableLines).not.toBeNull()
      expect((await askReturn(r.orderId, { type: 'refund', reason: 'damaged', back: [[0, 1]] })).status).toBe(201)
      expect((await orderRow(r.orderId)).status).toBe('return_requested')
      const asked = await db.queryMany<{ status: string; admin_notes: string | null }>(
        `SELECT status, admin_notes FROM return_requests WHERE order_id = $1 ORDER BY created_at`,
        [r.orderId]
      )
      expect(asked).toEqual([{ status: 'rejected', admin_notes: why }, { status: 'pending_approval', admin_notes: null }])
    } finally {
      if (limit === undefined) delete process.env.MONTHLY_RETURN_LIMIT
      else process.env.MONTHLY_RETURN_LIMIT = limit
    }
    await inGermany(async () => {
      const r = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, status: 'return_rejected' })
      await db.query(`INSERT INTO return_requests (order_id, user_id, type, status, reason, admin_notes) VALUES ($1, $2, 'refund', 'rejected', 'defective', 'Works as described.')`, [r.orderId, FIXTURES.customerId])
      const form = await shopReturn(r.orderId)
      expect([form.returnRequest.status, form.withdrawalRefund]).toEqual(['rejected', 913.2])
      expect((new Date(form.withdrawalUntil).getTime() - Date.now()) / 86_400_000).toBeCloseTo(12, 1)
      expect((await askReturn(r.orderId, { type: 'refund', reason: 'withdrawal' })).status).toBe(201)
    })
  })

  it('in the 14 days a refund asked as a withdrawal needs no photo, is kept and confirmed once, and every line back gives everything paid', async () => {
    await inGermany(async () => {
      const r = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, status: 'delivered' })
      const form = await shopReturn(r.orderId)
      // Delivered two days ago: twelve days left, and the form's sum for every line is everything paid.
      expect((new Date(form.withdrawalUntil).getTime() - Date.now()) / 86_400_000).toBeCloseTo(12, 1)
      expect([form.withdrawalRefund, form.wholeRefund]).toEqual([913.2, null])
      const asked = await askReturn(r.orderId, { type: 'refund', reason: 'withdrawal' })
      expect(asked.status).toBe(201)
      const { order_number } = (await db.queryOne<any>(`SELECT order_number FROM orders WHERE id = $1`, [r.orderId]))!
      expect(await withdrawals(r.orderId)).toEqual([
        { full_name: 'API Customer', order_reference: order_number, items: null, email: 'apitest-customer@jeffi.test', locale: 'en', user_id: FIXTURES.customerId },
      ])
      expect(store.confirmations).toEqual([expect.objectContaining({ to: 'apitest-customer@jeffi.test', order: order_number, items: null })])
      // Staff and shopper: everything paid goes back, the delivery included.
      const order = await orderRow(r.orderId)
      expect(await refunds.wholeWithdrawal(order, await requestRow(r.orderId))).toEqual({ amount: 913.2, delivery: 4.9 })
      expect((await shopReturn(r.orderId)).refundBreakdown).toEqual({ grossRefund: 913.2, charge: 0, netRefund: 913.2 })
    })
  })

  it('a withdrawal already declared on the page is not kept or confirmed twice; a part names its lines and leaves the delivery out', async () => {
    await inGermany(async () => {
      const declared = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, status: 'delivered', withdrew: true })
      expect((await askReturn(declared.orderId, { type: 'refund', reason: 'withdrawal' })).status).toBe(201)
      expect(await withdrawals(declared.orderId)).toHaveLength(1)
      expect(store.confirmations).toEqual([])
      const part = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, status: 'delivered' })
      expect((await askReturn(part.orderId, { type: 'refund', reason: 'withdrawal', back: [[1, 1]] })).status).toBe(201)
      expect((await withdrawals(part.orderId)).map(w => w.items)).toEqual(['1 × Lamp'])
      expect(store.confirmations).toEqual([expect.objectContaining({ items: '1 × Lamp' })])
      expect(await refunds.wholeWithdrawal(await orderRow(part.orderId), await requestRow(part.orderId))).toBe(null)
      expect((await shopReturn(part.orderId)).refundBreakdown).toEqual({ grossRefund: 458.3, charge: 0, netRefund: 458.3 })
      // The option is named once: in the line's name already (the shop saves it so), or beside it.
      const option = await returned({ payment: 'paid', lines: [...LAMPS, [1, 5]], back: [], paidBy: 'manual', status: 'delivered' })
      const [, named, beside] = await db.queryMany<{ id: string }>(`SELECT id FROM order_items WHERE order_id = $1 ORDER BY unit_price`, [option.orderId])
      await db.query(`UPDATE order_items SET product_name = 'Coffee - 250 g', variant_name = '250 g' WHERE id = $1`, [named.id])
      await db.query(`UPDATE order_items SET variant_name = 'Red' WHERE id = $1`, [beside.id])
      expect((await askReturn(option.orderId, { type: 'refund', reason: 'withdrawal', back: [[1, 1], [2, 1]] })).status).toBe(201)
      expect((await withdrawals(option.orderId))[0].items.split(', ').sort()).toEqual(['1 × Coffee - 250 g', '1 × Lamp - Red'])
    })
  })

  it('a withdrawal is money back in the 14 days, for a consumer: not an exchange, not later, not a business buyer', async () => {
    await inGermany(async () => {
      const r = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 4.9, status: 'delivered' })
      expect((await askReturn(r.orderId, { type: 'replacement', reason: 'withdrawal' })).status).toBe(400)
      await db.query(`UPDATE orders SET delivered_at = now() - interval '15 days' WHERE id = $1`, [r.orderId])
      expect([(await shopReturn(r.orderId)).withdrawalUntil, (await shopReturn(r.orderId)).withdrawalRefund]).toEqual([null, null])
      expect((await askReturn(r.orderId, { type: 'refund', reason: 'withdrawal' })).status).toBe(400)
      const business = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', status: 'delivered' })
      await db.query(`UPDATE orders SET user_id = (SELECT id FROM users WHERE email = 'uitest-business@jeffi.test') WHERE id = $1`, [business.orderId])
      const { withdrawalUntil } = await import('@/lib/orders/returns')
      expect(await withdrawalUntil(business.orderId)).toBe(null)
      expect(await withdrawals(r.orderId)).toEqual([])
      expect(await db.queryOne(`SELECT 1 FROM return_requests WHERE order_id = $1`, [r.orderId])).toBe(null)
    })
  })

  it('outside Europe there is no withdrawal reason: refused as before, and the form offers none', async () => {
    const r = await returned({ payment: 'paid', lines: LAMPS, back: [], paidBy: 'manual', shipping: 49, status: 'delivered' })
    const form = await shopReturn(r.orderId)
    expect([form.withdrawalUntil, form.withdrawalRefund]).toEqual([null, null])
    expect((await askReturn(r.orderId, { type: 'refund', reason: 'withdrawal' })).status).toBe(400)
    expect(await withdrawals(r.orderId)).toEqual([])
  })

  it('outside Europe a withdrawal on record changes nothing: the lines are refunded and the delivery stays out', async () => {
    store.charge = 100
    const r = await returned({ payment: 'paid', lines: LAMPS, back: BOTH, paidBy: 'manual', shipping: 49, withdrew: true })
    expect(await listed(r.orderId)).toEqual([undefined])
    expect(await listed(r.orderId, 'return_charge')).toEqual([undefined])
    const { plan, body } = await planThenProcess(r)
    expect(plan).toEqual({ kind: 'by_hand', net: 908.3, gross: 908.3, charge: 0, delivery: 0 })
    expect([body.grossRefund, body.charge, body.netRefund]).toEqual([908.3, 0, 908.3])
    const order = await orderRow(r.orderId)
    const request = await requestRow(r.orderId)
    expect(await refunds.wholeWithdrawal(order, request)).toBe(null)
    expect(await refunds.computeRefundableAmount(order, request)).toBe(908.3)
    const page = await shopReturn(r.orderId)
    expect([page.refundBreakdown, page.refundTotal, page.wholeRefund]).toEqual([{ grossRefund: 908.3, charge: 0, netRefund: 908.3 }, null, null])
  })
})
