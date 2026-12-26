// @vitest-environment node
//
// DB-backed (jeffi_test): the refund the order mail staff send by hand names (lib/orders/customer-mail.ts). An open
// return's after the return charge (none after a withdrawal), a finished one's what went back for it; rejected requests
// count for nothing. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// The mail reads through queryOne and queryMany: here they run in the case's transaction.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const run = async (sql: string, params?: unknown[]) => (await tx.client!.query(sql, params as any[])).rows
  return { ...real, queryOne: async (sql: string, params?: unknown[]) => (await run(sql, params))[0] ?? null, queryMany: run }
})
vi.mock('@/lib/shared/customer-links', () => ({ orderUrl: async () => 'https://shop.test/orders/o' }))
vi.mock('@/lib/templates/variables', () => ({ resolveTemplateVariables: async (a: { extra: Record<string, string> }) => a.extra }))
const store = vi.hoisted(() => ({ region: null as unknown }))
vi.mock('@/lib/region/store-region-server', async () => ({ getStoreRegion: async () => store.region ?? (await import('@/lib/region/store-region')).INDIA_REGION }))
vi.mock('@/lib/catalog/site-controls', () => ({ getBusinessValues: async () => ({ returnStandardCharge: 100 }) }))

describe.skipIf(!API_DB_ENABLED)('the refund an order mail names (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let orderMailVars: typeof import('@/lib/orders/customer-mail').orderMailVars
  let c: PoolClient
  const tag = uniqueSuffix()
  let n = 0

  const id = async (sql: string, params: unknown[]) => (await c.query<{ id: string }>(`${sql} RETURNING id`, params)).rows[0].id
  const order = (total: number, payment: string, over: { original?: string; createdAt?: string } = {}) =>
    id(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, original_order_id, created_at)
       VALUES ($1, 'returned', $2, 'online', $3, $3, $4, COALESCE($5::timestamptz, now()))`,
      [`MAIL-${tag}-${++n}`, payment, total, over.original ?? null, over.createdAt ?? null]
    )
  /** A refund request of the order asking `asks` for one line, made at `at`. */
  const request = async (orderId: string, status: string, asks: number, at: string) => {
    const p = await id(`INSERT INTO products (sku, name, slug, base_price) VALUES ($1, $1, $1, 100)`, [`mail-${tag}-${++n}`])
    const line = await id(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'Lamp', 1, $3, $3)`,
      [orderId, p, asks]
    )
    const rr = await id(`INSERT INTO return_requests (order_id, type, status, reason, created_at) VALUES ($1, 'refund', $2, 'damaged', $3)`, [
      orderId,
      status,
      at,
    ])
    await c.query(
      `INSERT INTO return_request_items (return_request_id, order_item_id, quantity, unit_price, refund_amount) VALUES ($1, $2, 1, $3, $3)`,
      [rr, line, asks]
    )
  }
  /** A payment of the order with what went back on it: [amount, at] each. */
  const paid = (orderId: string, amount: number, refunds: [number, string][]) =>
    c.query(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response)
       VALUES ($1, 'upi', 'razorpay', $2, $3, 'completed', $4)`,
      [orderId, `pay_${tag}_${++n}`, amount, JSON.stringify({ partial_refunds: refunds.map(([a, at], i) => ({ id: `rfnd_${n}_${i}`, amount: a, purpose: 'return', at })) })]
    )
  const named = async (orderId: string) => (await orderMailVars(orderId))!.vars.refund_amount
  /** The shopper's declaration of withdrawal from a store in Europe, matched to the order. */
  const withdrew = (orderId: string) =>
    c.query(
      `INSERT INTO withdrawal_requests (order_id, full_name, order_reference, email, locale) VALUES ($1, 'A. Kunde', $2, 'kunde@example.com', 'de')`,
      [orderId, `MAIL-${tag}`]
    )

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    orderMailVars = (await import('@/lib/orders/customer-mail')).orderMailVars
  })
  beforeEach(async () => {
    c = await db.getClient()
    tx.client = c
    await c.query('BEGIN')
  })
  afterEach(async () => {
    store.region = null
    await c.query('ROLLBACK')
    tx.client = null
    c.release()
  })
  afterAll(endPool)

  it("names the open return's 500 less the 100 charge, not a rejected request's 1,200 added to it", async () => {
    const o = await order(1200, 'paid')
    await paid(o, 1200, [])
    await request(o, 'rejected', 1200, '2026-12-01T10:00:00Z')
    await request(o, 'received', 500, '2026-12-05T10:00:00Z')
    expect(await named(o)).toBe('400.00')
  })

  it('keeps no return charge back once the shopper withdrew, also from the order a replacement replaced', async () => {
    const o = await order(1200, 'paid')
    await paid(o, 1200, [])
    await request(o, 'received', 500, '2026-12-05T10:00:00Z')
    await withdrew(o)
    expect(await named(o)).toBe('500.00')
    const first = await order(1000, 'paid')
    const rpl = await order(450, 'paid', { original: first })
    await request(rpl, 'received', 450, '2026-12-05T10:00:00Z')
    expect(await named(rpl)).toBe('350.00')
    await withdrew(first)
    expect(await named(rpl)).toBe('450.00')
  })

  it('names what went back for the last return, not an earlier return or what is still owed', async () => {
    const o = await order(1200, 'paid')
    await request(o, 'completed', 300, '2026-12-01T10:00:00Z')
    await request(o, 'completed', 900, '2026-12-05T10:00:00Z')
    // 300 for the first return; 200 of the second's 800 so far.
    await paid(o, 1200, [[300, '2026-12-02T10:00:00Z'], [200, '2026-12-06T10:00:00Z']])
    expect(await named(o)).toBe('200.00')
  })

  it('names nothing for a return of an order nothing was paid for', async () => {
    const o = await order(1200, 'unpaid')
    await request(o, 'completed', 1200, '2026-12-05T10:00:00Z')
    expect(await named(o)).toBe('0.00')
  })

  it("names a replacement's refund, booked on the order it replaced", async () => {
    const first = await order(1000, 'paid', { createdAt: '2026-11-20T10:00:00Z' })
    const rpl = await order(450, 'paid', { original: first, createdAt: '2026-12-01T10:00:00Z' })
    await request(rpl, 'completed', 450, '2026-12-04T10:00:00Z')
    // 500 went back for the first order's own return before the replacement; 350 for the replacement's.
    await paid(first, 1000, [[500, '2026-11-25T10:00:00Z'], [350, '2026-12-05T10:00:00Z']])
    expect(await named(rpl)).toBe('350.00')
  })

  it("names a cancelled order's total until a refund is booked, then what went back", async () => {
    const o = await order(1200, 'paid')
    await c.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [o])
    expect(await named(o)).toBe('1,200.00')
    await paid(o, 1200, [[700, '2026-12-06T10:00:00Z']])
    expect(await named(o)).toBe('700.00')
  })

  it('names everything paid, the delivery included, once the shopper withdrew from the whole order in a store in Europe', async () => {
    const { defaultsForCountry } = await import('@/lib/region/store-region')
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const o = await id(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, shipping_amount, total_amount, currency)
       VALUES ($1, 'return_received', 'paid', 'online', 908.30, 4.90, 913.20, 'EUR')`,
      [`MAIL-${tag}-${++n}`]
    )
    await paid(o, 913.2, [])
    await request(o, 'received', 908.3, '2026-12-05T10:00:00Z')
    // No withdrawal: the lines less the 100 charge; withdrawn: everything paid.
    expect(await named(o)).toBe('808.30')
    await withdrew(o)
    expect(await named(o)).toBe('913.20')
  })
})
