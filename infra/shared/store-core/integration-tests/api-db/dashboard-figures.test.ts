// @vitest-environment node
//
// DB-backed (jeffi_test): the dashboard's figures on made-up orders, in India and in Germany. Its days are the store's
// days. Each case starts from no orders, in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// Every query of the dashboard runs in the case's transaction, one after the other: it is one client.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null, last: Promise.resolve() as Promise<unknown> }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const rows = (client: PoolClient, sql: string, params?: unknown[]) => {
    const run = tx.last.then(() => client.query(sql, params))
    tx.last = run.catch(() => null)
    return run.then(r => r.rows)
  }
  return {
    ...real,
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await rows(tx.client, sql, params))[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? rows(tx.client, sql, params) : real.queryMany(sql, params)),
    queryCount: async (sql: string, params?: unknown[]) =>
      tx.client ? Number(Object.values((await rows(tx.client, sql, params))[0] ?? { n: 0 })[0]) : real.queryCount(sql, params),
  }
})

const TZ = '(SELECT public.store_tz())'
/** The store's midnight `days` from today, plus `time`, as a timestamptz. */
const storeTime = (days: number, time = '00:00:00') =>
  `((date_trunc('day', NOW() AT TIME ZONE ${TZ}) + INTERVAL '${days} days' + TIME '${time}') AT TIME ZONE ${TZ})`

describe.skipIf(!API_DB_ENABLED)('the dashboard figures (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let q: typeof import('@/lib/queries/dashboard')
  let c: PoolClient
  const tag = uniqueSuffix()
  let seq = 0

  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const storeZone = async (tz: string) => {
    await sql(`DELETE FROM site_settings WHERE key = 'store_time_zone'`)
    await sql(`INSERT INTO site_settings (key, value) VALUES ('store_time_zone', $1)`, [tz])
  }
  /** One order placed `days` from today at `time` on the store's clock. */
  const order = async (days: number, time = '00:00:00', o: { status?: string; paid?: boolean; total?: number } = {}) =>
    (
      await sql<{ id: string }>(
        `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, source, created_at)
         VALUES ($1, $2, $3, $4, $4, 'online', ${storeTime(days, time)}) RETURNING id`,
        [`DASH-${tag}-${++seq}`, o.status ?? 'confirmed', o.paid === false ? 'unpaid' : 'paid', o.total ?? 100]
      )
    )[0].id

  /** `qty` of the case's one product, which has a category and a brand, on the order. */
  let product: { id: string; name: string; category: string; brand: string } | null = null
  const item = async (orderId: string, qty: number, price = 100) => {
    const p = (product ??= (
      await sql<{ id: string; name: string; category: string; brand: string }>(
        `WITH c AS (INSERT INTO categories (name, slug) VALUES ($1, $1) RETURNING id, name),
              b AS (INSERT INTO brands (name, slug) VALUES ($1, $1) RETURNING id, name)
         INSERT INTO products (name, slug, sku, base_price, category_id, brand_id) SELECT $1, $1, $1, 100, c.id, b.id FROM c, b
         RETURNING id, name, $1 AS category, $1 AS brand`,
        [`dash-${tag}`]
      )
    )[0])
    await sql(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, $3, $4, $5, $6)`, [
      orderId, p.id, p.name, qty, price, qty * price,
    ])
    return p
  }
  const userOf = async (orderId: string) => {
    const [u] = await sql<{ id: string }>(`INSERT INTO users (email) VALUES ($1) RETURNING id`, [`dash-${tag}-${++seq}@jeffi.test`])
    await sql(`UPDATE orders SET user_id = $1 WHERE id = $2`, [u.id, orderId])
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    q = await import('@/lib/queries/dashboard')
  })
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query('TRUNCATE orders CASCADE')
    await c.query('TRUNCATE expenses CASCADE')
    product = null
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  for (const tz of ['Asia/Kolkata', 'Europe/Berlin']) {
    describe(tz, () => {
      beforeEach(() => storeZone(tz))

      it("starts today at the store's midnight and compares with yesterday up to this time of day", async () => {
        await order(0)
        await order(-1)
        await order(-1, '23:59:59')
        const { kpis } = await q.getDashboardAnalytics('today')
        expect([kpis.orders, kpis.ordersPrev]).toEqual([1, 1])
      })

      it('takes 7 and 30 whole store days with today the last', async () => {
        await order(-6)
        await order(-7, '23:59:59')
        await order(-29)
        await order(-30, '23:59:59')
        expect((await q.getDashboardAnalytics('7d')).kpis.orders).toBe(1)
        expect((await q.getDashboardAnalytics('30d')).kpis.orders).toBe(3)
      })

      it("cuts the chart on the store's clock and names the store's day", async () => {
        await order(-2, '00:30:00')
        await order(-2, '23:30:00')
        await order(0)
        const [{ d2, d0 }] = await sql<{ d2: string; d0: string }>(
          `SELECT to_char((NOW() AT TIME ZONE ${TZ})::date - 2, 'YYYY-MM-DD') AS d2, to_char((NOW() AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD') AS d0`
        )
        const week = (await q.getDashboardAnalytics('7d')).trend.filter(p => p.orders)
        expect(week.map(p => [p.label, p.orders])).toEqual([[d2, 2], [d0, 1]])
        const today = (await q.getDashboardAnalytics('today')).trend.filter(p => p.orders)
        expect(today.map(p => [p.label, p.orders])).toEqual([[`${d0}T00:00`, 1]])
      })

      it('shows every bucket of the range from its start to now, the empty ones zero', async () => {
        await order(-3)
        const [{ hour, weeks, d6 }] = await sql<{ hour: number; weeks: number; d6: string }>(
          `SELECT EXTRACT(HOUR FROM NOW() AT TIME ZONE ${TZ})::int AS hour,
                  ((date_trunc('week', NOW() AT TIME ZONE ${TZ})::date - date_trunc('week', (NOW() AT TIME ZONE ${TZ}) - INTERVAL '89 days')::date) / 7 + 1)::int AS weeks,
                  to_char((NOW() AT TIME ZONE ${TZ})::date - 6, 'YYYY-MM-DD') AS d6`
        )
        const week = (await q.getDashboardAnalytics('7d')).trend
        expect(week.map(p => p.orders)).toEqual([0, 0, 0, 1, 0, 0, 0])
        expect(week[0]).toMatchObject({ label: d6, revenue: 0, paidOrders: 0, customers: 0, units: 0, aov: 0 })
        expect((await q.getDashboardAnalytics('30d')).trend).toHaveLength(30)
        expect((await q.getDashboardAnalytics('today')).trend).toHaveLength(hour + 1)
        expect((await q.getDashboardAnalytics('90d')).trend).toHaveLength(weeks)
        expect((await q.getDashboardAnalytics('year')).trend).toHaveLength(12)
      })

      it('compares each week with the same days 90 days before: an order a day all along makes two equal lines', async () => {
        // Days are taken off the store's clock: off the timestamp, midnight before a change of the clocks would be 1 am.
        await sql(`INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, source, created_at)
                   SELECT 'DASH-${tag}-d' || d, 'confirmed', 'paid', 100, 100, 'online', (${storeTime(0)} AT TIME ZONE ${TZ} - d * INTERVAL '1 day') AT TIME ZONE ${TZ} FROM generate_series(0, 179) d`)
        const { trend, trendPrev } = await q.getDashboardAnalytics('90d')
        expect(trendPrev.map(p => p.orders)).toEqual(trend.map(p => p.orders))
        expect(trend.reduce((n, p) => n + p.orders, 0)).toBe(90)
      })

      it('leaves drafts out of every figure, and cancelled orders out of what was sold', async () => {
        const sold = await order(-1, '10:00:00', { total: 300 })
        const product = await item(sold, 3)
        await userOf(sold)
        const cancelled = await order(-1, '11:00:00', { status: 'cancelled', paid: false, total: 500 })
        await item(cancelled, 5)
        await userOf(cancelled)
        const draft = await order(-1, '12:00:00', { status: 'draft', total: 2000 })
        await item(draft, 20)
        await userOf(draft)
        const a = await q.getDashboardAnalytics('7d')
        expect(a.kpis).toMatchObject({ orders: 2, customers: 2, revenue: 300 })
        expect(a.flow.placed).toBe(2)
        expect(a.trend.reduce((n, p) => n + p.units, 0)).toBe(3)
        expect(a.topCategories).toEqual([{ id: expect.any(String), name: product.category, units: 3, revenue: 300 }])
        expect(a.topBrands).toEqual([{ name: product.brand, units: 3, revenue: 300 }])
        expect(a.insights.money.units).toBe(3)
        expect(a.customerSplit.newCustomers).toBe(2)
        const period = await q.getDashboardPeriod('7d')
        expect(period.topProducts).toEqual([{ id: product.id, name: product.name, qty: 3, revenue: 300 }])
        expect(period.recentOrders.map((o: { id: string }) => o.id).sort()).toEqual([sold, cancelled].sort())
        expect((await q.getDashboardMetrics()).recentOrders.map((o: { id: string }) => o.id)).not.toContain(draft)
      })

      it('takes the margin as the Products page does, and counts the units of the orders the revenue counts', async () => {
        const made = async (name: string, cost: number | null) =>
          (await sql<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price, cost_price) VALUES ($1, $1, $1, 118, $2) RETURNING id`, [`dash-${tag}-${name}`, cost]))[0].id
        const [costed, unknown] = [await made('costed', 60), await made('unknown', null)]
        const sell = (orderId: string, id: string, qty: number) =>
          sql(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, gst_rate) VALUES ($1, $2, 'x', $3::int, 118, $3::int * 118, 18)`, [orderId, id, qty])
        const paid = await order(-1, '10:00:00', { total: 472 })
        await sell(paid, costed, 2)
        await sell(paid, unknown, 2)
        await sell(await order(-1, '11:00:00', { status: 'returned', total: 118 }), costed, 1)
        await sell(await order(-1, '12:00:00', { status: 'pending', paid: false, total: 590 }), costed, 5)
        await sell(await order(-8, '10:00:00', { total: 118 }), costed, 1)

        const { insights, kpis } = await q.getDashboardAnalytics('7d')
        expect(kpis.revenue).toBe(590)
        expect(insights.money).toMatchObject({ gross: 80, grossPrev: 40, marginPct: 40, units: 5, unitsPrev: 1, costCoveragePct: 60 })
        const byProduct = new Map(insights.marginByProduct.map(m => [m.id, m.marginPct]))
        expect([byProduct.get(costed), byProduct.get(unknown)]).toEqual([40, null])

        const { periodSql } = await import('@/lib/overviews/products')
        const { margin } = await import('@/lib/overviews/catalog')
        const day = `(NOW() AT TIME ZONE ${TZ})::date`
        const [d] = await sql<Record<'a' | 'b' | 'c' | 'd', string>>(`SELECT (${day} - 6)::text AS a, (${day})::text AS b, (${day} - 13)::text AS c, (${day} - 7)::text AS d`)
        const page = (await sql<{ cur: boolean; costed_net: string; cost: string }>(periodSql(), [d.a, d.b, d.c, d.d])).find(r => r.cur)!
        expect(margin(Number(page.costed_net), Number(page.cost))).toBeCloseTo(insights.money.marginPct! / 100)
      })

      it('averages the paid revenue over the paid orders, now and in the period before', async () => {
        await order(-1, '10:00:00', { total: 911.5 })
        await order(-1, '11:00:00', { total: 1000 })
        await order(-1, '12:00:00', { status: 'pending', paid: false, total: 500 })
        await order(-8, '10:00:00', { total: 800 })
        await order(-8, '11:00:00', { status: 'cancelled', paid: false, total: 100 })
        const { kpis } = await q.getDashboardAnalytics('7d')
        expect(kpis).toMatchObject({ revenue: 1911.5, orders: 3, aov: 956, revenuePrev: 800, ordersPrev: 2, aovPrev: 800 })
      })

      it('counts the return rate over the orders delivered, returned ones included', async () => {
        const delivered = async (status: string, returned?: string) => {
          const id = await order(-2, '10:00:00', { status })
          await sql(`UPDATE orders SET delivered_at = created_at + INTERVAL '1 day' WHERE id = $1`, [id])
          if (returned) await sql(`INSERT INTO return_requests (order_id, type, reason, status) VALUES ($1, 'return', 'damaged', $2)`, [id, returned])
          return id
        }
        await delivered('returned', 'completed')
        await delivered('returned', 'completed')
        expect((await q.getDashboardAnalytics('7d')).insights.fulfilment.returnRate).toBe(100)
        await delivered('delivered', 'rejected')
        const f = (await q.getDashboardAnalytics('7d')).insights.fulfilment
        expect([f.returnRate, f.returnsInRange]).toEqual([66.7, 3])
      })

      it("counts the expenses of the range's store days only, though the database runs on UTC", async () => {
        const spend = (back: number, amount: number) =>
          sql(
            `INSERT INTO expenses (expense_number, supplier_name, amount, total_amount, expense_date)
             VALUES ($1, 'Dash supplier', $2, $2, (NOW() AT TIME ZONE ${TZ})::date - $3::int)`,
            [`DASH-EXP-${tag}-${++seq}`, amount, back]
          )
        await spend(6, 40)
        await spend(7, 1000)
        expect((await q.getDashboardAnalytics('7d')).insights.cash.expenses).toBe(40)
      })

      /** A paid order of `source`, paid by `mode`, placed today. */
      const paidBy = async (source: string, mode: string | null, total: number) =>
        (
          await sql<{ id: string }>(
            `INSERT INTO orders (order_number, status, payment_status, payment_mode, subtotal, total_amount, source, created_at)
             VALUES ($1, 'confirmed', 'paid', $2, $3, $3, $4, ${storeTime(0)}) RETURNING id`,
            [`DASH-${tag}-${++seq}`, mode, total, source]
          )
        )[0].id

      it('splits payments: the shop and the portal paid online; a counter sale or a typed invoice is other', async () => {
        await paidBy('online', 'razorpay', 100)
        await paidBy('business', 'bank_transfer', 200)
        await paidBy('online', 'cod', 50)
        await paidBy('cash_sale', 'cash', 400)
        await paidBy('offline', 'upi', 800)
        const { payment } = await q.getDashboardAnalytics('7d')
        expect([payment.online, payment.cod, payment.other]).toEqual([300, 50, 1200])
      })

      it("converts the shop's views into the shop's orders, not into units or counter sales", async () => {
        await sql('TRUNCATE product_views')
        const p = await item(await paidBy('online', 'razorpay', 300), 3)
        await item(await paidBy('cash_sale', 'cash', 500), 5)
        for (let i = 0; i < 4; i++) await sql(`INSERT INTO product_views (product_id, session_id) VALUES ($1, $2)`, [p.id, `dash-${tag}-${i}`])
        const viewed = (await q.getDashboardAnalytics('7d')).insights.topViewed.find(v => v.id === p.id)
        expect(viewed).toMatchObject({ views: 4, units: 8, conversion: 25 })
      })
    })
  }
})
