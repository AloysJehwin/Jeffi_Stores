// @vitest-environment node
//
// DB-backed API test (jeffi_test tier) — storefront (public) transactions route.
// Single GET handler: the payments of the customer's own orders and those paid without one, paginated.
// Exercises real auth (401), ownership scoping, payment shape mapping, and pagination.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('storefront transactions API (real DB)', () => {
  let GET: (req: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let sid = ''
  const userId = FIXTURES.customerId

  const sfx = uniqueSuffix()
  const myOrderId = `00000000-0000-4000-d111-${sfx.slice(0, 12)}`
  const otherUserId = `00000000-0000-4000-d222-${sfx.slice(0, 12)}`
  const otherOrderId = `00000000-0000-4000-d333-${sfx.slice(0, 12)}`
  const allOrderIds = [myOrderId, otherOrderId]
  // transaction_id is UNIQUE; keep per-run distinct.
  const myTxns = Array.from({ length: 12 }, (_, i) => `TXN-${sfx}-${String(i).padStart(2, '0')}`)
  const otherTxn = `TXN-${sfx}-OTHER`

  async function seedOrder(id: string, uid: string, num: string) {
    await db.query(
      `INSERT INTO orders (id, order_number, user_id, customer_email, customer_name,
        status, payment_status, subtotal, total_amount)
       VALUES ($1,$2,$3,$4,'API Customer','confirmed','paid',100,100)`,
      [id, num, uid, 'apitest-txn@jeffi.test']
    )
  }

  async function seedPayment(orderId: string, txnId: string, amount: number, status: string, method = 'card', gateway = 'razorpay') {
    await db.query(
      `INSERT INTO payments (order_id, transaction_id, payment_method, payment_gateway, amount, status)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [orderId, txnId, method, gateway, amount, status]
    )
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    GET = (await import('@storefront/app/api/(public)/transactions/route')).GET as any
    ;({ sid } = await makeCustomerSession(auth, userId))

    await db.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = $1`, [otherUserId]).catch(() => {})

    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, is_active) VALUES ($1,$2,'Other','User',true)`,
      [otherUserId, `other-txn-${sfx}@jeffi.test`]
    )
    await seedOrder(myOrderId, userId, `ORD-TXN-${sfx}-A`)
    await seedOrder(otherOrderId, otherUserId, `ORD-TXN-${sfx}-O`)

    // 12 payments for our order (to prove pagination), plus one for the other user's order.
    for (let i = 0; i < myTxns.length; i++) {
      await seedPayment(myOrderId, myTxns[i], 50 + i, i === 0 ? 'captured' : 'pending')
    }
    await seedPayment(otherOrderId, otherTxn, 999, 'captured')
  })

  afterAll(async () => {
    await db.query(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [allOrderIds]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = $1`, [otherUserId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='customer'`, [userId]).catch(() => {})
    await endPool()
  })

  it('GET 401 without a session', async () => {
    const res = await GET(await apiRequest('GET', 'http://localhost/api/transactions') as any)
    expect(res.status).toBe(401)
  })

  it('GET returns the customer transactions, scoped to their orders', async () => {
    const res = await GET(await apiRequest('GET', 'http://localhost/api/transactions', { sid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(Array.isArray(body.transactions)).toBe(true)
    expect(body.pageSize).toBe(10)
    expect(body.page).toBe(1)
    // 12 payments seeded for this user, but page size caps the list at 10.
    expect(body.total).toBe(12)
    expect(body.transactions.length).toBe(10)
    const txnIds = body.transactions.map((t: any) => t.transactionId)
    // The other user's payment is never returned.
    expect(txnIds).not.toContain(otherTxn)
    for (const id of txnIds) expect(myTxns).toContain(id)
    // Mapped shape: amount parsed to number, order join fields present.
    const first = body.transactions[0]
    expect(typeof first.amount).toBe('number')
    expect(first.orderId).toBe(myOrderId)
    expect(first.orderNumber).toBe(`ORD-TXN-${sfx}-A`)
    expect(first.paymentGateway).toBe('razorpay')
  })

  it('GET page=2 returns the remaining 2 transactions', async () => {
    const res = await GET(await apiRequest('GET', 'http://localhost/api/transactions?page=2', { sid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.page).toBe(2)
    expect(body.total).toBe(12)
    expect(body.transactions.length).toBe(2)
  })

  it('GET lists a payment closed by a refund of one line as paid, with what went back beside it', async () => {
    const { makeAdminSession } = await import('../../../infra/shared/store-core/integration-tests/db/helpers')
    const auth = await import('@/lib/auth/auth-sessions')
    const refund = (await import('@storefront/app/api/(public)/orders/[id]/refund/route')).POST as (req: any, ctx: any) => Promise<Response>
    const admin = await makeAdminSession(auth, FIXTURES.adminId, ['orders:write'])
    const buyer = `00000000-0000-4000-d555-${sfx.slice(0, 12)}`
    await db.query(`INSERT INTO users (id, email, is_active) VALUES ($1, $2, true)`, [buyer, `part-txn-${sfx}@jeffi.test`])
    const { sid: mine } = await makeCustomerSession(auth, buyer)
    const orders = ['P', 'F', 'T', 'S'].map((k, i) => ({ k, id: `00000000-0000-4000-d66${i}-${sfx.slice(0, 12)}` }))
    try {
      for (const o of orders) {
        await seedOrder(o.id, buyer, `ORD-TXN-${sfx}-${o.k}`)
        await db.query(`UPDATE orders SET total_amount = 914.80 WHERE id = $1`, [o.id])
        await seedPayment(o.id, `BANK-${sfx}-${o.k}`, 914.8, 'completed', 'bank_transfer', 'bank_transfer')
      }
      // A top-up beside it: the refund drew on the first payment only, and closed both.
      await seedPayment(orders[2].id, `BANK-${sfx}-T2`, 20, 'completed', 'bank_transfer', 'bank_transfer')
      for (const [i, amount] of [10.9, 914.8, 10.9].entries()) {
        const req = await apiRequest('POST', 'http://localhost/api/test', { sid: admin.sid, body: { amount, notify: false, external: { method: 'bank_transfer', reference: 'SEPA-7' } } })
        const res = await refund(req, { params: Promise.resolve({ id: orders[i].id }) })
        expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
      }
      // Standing, with a part the gateway sent back.
      await db.query(`UPDATE payments SET gateway_response = $2 WHERE order_id = $1`, [orders[3].id, JSON.stringify({ partial_refunds: [{ id: 'rfnd_1', amount: 40.1, purpose: 'order_adjustment' }] })])
      const { transactions, total } = await (await GET((await apiRequest('GET', 'http://localhost/api/transactions', { sid: mine })) as any)).json()
      const of = (k: string) => transactions.filter((t: any) => t.orderNumber.endsWith(`-${k}`)).map((t: any) => [t.status, t.amount, t.transactionId])
      expect(of('P').sort()).toEqual([['completed', 914.8, `BANK-${sfx}-P`], ['refunded', 10.9, null]])
      expect(of('F')).toEqual([['refunded', 914.8, `BANK-${sfx}-F`]])
      expect(of('T').sort()).toEqual([['completed', 20, `BANK-${sfx}-T2`], ['completed', 914.8, `BANK-${sfx}-T`], ['refunded', 10.9, null]])
      expect(of('S').sort()).toEqual([['completed', 914.8, `BANK-${sfx}-S`], ['refunded', 40.1, 'rfnd_1']])
      expect(total).toBe(8)
      expect(JSON.stringify(transactions)).not.toContain('SEPA-7')
    } finally {
      await db.query(`DELETE FROM orders WHERE user_id = $1`, [buyer])
      await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 OR id = $2`, [buyer, admin.id])
      await db.query(`DELETE FROM users WHERE id = $1`, [buyer])
    }
  })

  it('GET lists an order paid without a payment of ours: its day, way and amount, and the refund given by hand', async () => {
    const { makeAdminSession } = await import('../../../infra/shared/store-core/integration-tests/db/helpers')
    const auth = await import('@/lib/auth/auth-sessions')
    const refund = (await import('@storefront/app/api/(public)/orders/[id]/refund/route')).POST as (req: any, ctx: any) => Promise<Response>
    const admin = await makeAdminSession(auth, FIXTURES.adminId, ['orders:write'])
    const buyer = `00000000-0000-4000-d777-${sfx.slice(0, 12)}`
    const mail = `hand-txn-${sfx}@jeffi.test`
    const phone = `9${String(Date.now()).slice(-9)}`
    await db.query(`INSERT INTO users (id, email, phone, is_active) VALUES ($1, $2, $3, true)`, [buyer, mail, phone])
    const { sid: mine } = await makeCustomerSession(auth, buyer)
    const ids: Record<string, string> = {}
    const order = async (k: string, cols: Record<string, unknown> = {}) => {
      const row = {
        order_number: `ORD-HAND-${sfx}-${k}`, user_id: buyer, customer_email: mail, customer_name: 'Hand Paid', status: 'confirmed', payment_status: 'paid',
        source: 'offline', subtotal: 899, total_amount: 899, paid_at: '2026-12-03T06:30:00Z', ...cols,
      }
      const names = Object.keys(row)
      const made = await db.queryOne<{ id: string }>(
        `INSERT INTO orders (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
        Object.values(row)
      )
      return (ids[k] = made!.id)
    }
    try {
      await order('BACK', { paid_via: 'bank_transfer' })
      // Placed at the checkout and still waited for there, when staff said the money came by cheque.
      await seedPayment(await order('WAIT', { source: 'online', payment_mode: 'bank_transfer', paid_via: 'cheque' }), `BANK-${sfx}-WAIT`, 899, 'pending', 'bank_transfer', 'bank_transfer')
      // Cash at the door: that day, not the one the courier paid the store on.
      await order('DOOR', { source: 'online', payment_mode: 'cod', paid_via: 'bank_transfer', paid_at: '2026-12-20T06:30:00Z', delivered_at: '2026-12-08T06:30:00Z' })
      // Typed with its invoice, and made out to them without an account.
      await order('BILL', { user_id: null, customer_phone: phone, payment_mode: 'cash', paid_at: null, invoice_date: '2026-11-28T06:30:00Z' })
      // Lines added and paid for later: the first payment was the rest.
      await seedPayment(await order('MORE', { paid_via: 'upi' }), `TOP-${sfx}`, 99, 'completed', 'razorpay', 'razorpay')
      await db.query(`UPDATE payments SET gateway_response = '{"purpose":"order_adjustment"}' WHERE transaction_id = $1`, [`TOP-${sfx}`])
      // Refunded, with nothing written down of it.
      await order('GONE', { payment_status: 'refunded', paid_via: 'cash' })
      // No row of their own: one not paid, a marketplace's money, a replacement, one with a payment, somebody else's.
      await order('OPEN', { payment_status: 'pending', paid_at: null })
      await order('SHOP', { source: 'amazon', payment_mode: 'marketplace' })
      await order('SWAP', { original_order_id: ids.BACK })
      await seedPayment(await order('PAID', { source: 'online' }), `PAY-${sfx}`, 899, 'completed')
      await order('ELSE', { user_id: otherUserId })
      const req = await apiRequest('POST', 'http://localhost/api/test', { sid: admin.sid, body: { amount: 799, notify: false, external: { method: 'bank_transfer', reference: 'SEPA-9' } } })
      const res = await refund(req, { params: Promise.resolve({ id: ids.BACK }) })
      expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)

      const { transactions, total } = await (await GET((await apiRequest('GET', 'http://localhost/api/transactions', { sid: mine })) as any)).json()
      const of = (k: string) => transactions.filter((t: any) => t.orderNumber.endsWith(`-${k}`)).map((t: any) => [t.status, t.amount, t.paymentMethod, String(t.createdAt).slice(0, 10)])
      const today = new Date().toISOString().slice(0, 10)
      expect(of('BACK')).toEqual([['refunded', 799, 'bank_transfer', today], ['completed', 899, 'bank_transfer', '2026-12-03']])
      expect(of('WAIT')).toEqual([['completed', 899, 'cheque', '2026-12-03']])
      expect(of('DOOR')).toEqual([['completed', 899, 'cod', '2026-12-08']])
      expect(of('BILL')).toEqual([['completed', 899, 'cash', '2026-11-28']])
      expect(of('MORE')).toEqual([['completed', 99, 'razorpay', today], ['completed', 800, 'upi', '2026-12-03']])
      expect(of('GONE')).toEqual([['refunded', 899, 'cash', '2026-12-03']])
      expect(of('PAID')).toEqual([['completed', 899, 'card', today]])
      expect(transactions).toHaveLength(9)
      expect(total).toBe(9)
      expect(JSON.stringify(transactions)).not.toContain('SEPA-9')
    } finally {
      await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [Object.values(ids)])
      await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 OR id = $2`, [buyer, admin.id])
      await db.query(`DELETE FROM users WHERE id = $1`, [buyer])
    }
  })

  it('GET clamps a non-positive page to 1', async () => {
    const res = await GET(await apiRequest('GET', 'http://localhost/api/transactions?page=0', { sid }) as any)
    expect(res.status).toBe(200)
    expect((await res.json()).page).toBe(1)
    // NOTE: ?page=abc → parseInt NaN → Math.max(1,NaN)=NaN → offset NaN → int8 scan 500.
    // Latent route bug (Math.max does not coerce NaN); not asserted here so the test does not pin a 500.
  })

  it('GET returns an empty well-formed page for a customer with no transactions', async () => {
    const auth = await import('@/lib/auth/auth-sessions')
    const { sid: emptySid } = await makeCustomerSession(auth, otherUserId)
    // otherUser DOES own a payment — so instead use a brand-new user with none.
    const freshUserId = `00000000-0000-4000-d444-${sfx.slice(0, 12)}`
    await db.query(
      `INSERT INTO users (id, email, first_name, last_name, is_active) VALUES ($1,$2,'Fresh','User',true)`,
      [freshUserId, `fresh-txn-${sfx}@jeffi.test`]
    )
    const { sid: freshSid } = await makeCustomerSession(auth, freshUserId)
    const res = await GET(await apiRequest('GET', 'http://localhost/api/transactions', { sid: freshSid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.total).toBe(0)
    expect(body.transactions.length).toBe(0)
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = ANY($1::uuid[]) AND principal_type='customer'`, [[otherUserId, freshUserId]]).catch(() => {})
    await db.query(`DELETE FROM users WHERE id = $1`, [freshUserId]).catch(() => {})
    void emptySid
  })
})
