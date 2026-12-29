// @vitest-environment node
//
// DB-backed (jeffi_test): the same made-up orders read by the dashboard, the Orders overview and Finance's overview for
// the same store days, in India and in Germany. Where two pages claim the same figure they show the same number; where
// they mean another thing (an average of other orders, P&L sales) the figure is pinned. In a transaction rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// Every query runs in the case's transaction, one after the other: it is one client.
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
vi.mock('@/lib/auth/jwt', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/auth/jwt')>()),
  requireAdminScope: async () => ({ id: 'dash-admin', role: 'manager', scopes: ['orders:read', 'financial:read'] }),
}))

const TZ = '(SELECT public.store_tz())'
const storeTime = (days: number, time: string) =>
  `((date_trunc('day', NOW() AT TIME ZONE ${TZ}) + INTERVAL '${days} days' + TIME '${time}') AT TIME ZONE ${TZ})`

type Figures = { revenue: number; orders: number; average: number | null }

describe.skipIf(!API_DB_ENABLED)('the dashboard, the Orders overview and Finance on the same orders (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let dashboard: typeof import('@/lib/queries/dashboard')
  let overviewGet: (req: any) => Promise<Response>
  let financeGet: (req: any) => Promise<Response>
  let c: PoolClient
  const tag = uniqueSuffix()
  let seq = 0

  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const order = (days: number, time: string, status: string, payment: string, total: number, mode = 'razorpay') =>
    sql(
      `INSERT INTO orders (order_number, status, payment_status, payment_mode, subtotal, total_amount, source, created_at)
       VALUES ($1, $2, $3, $4, $5, $5, 'online', ${storeTime(days, time)})`,
      [`AGREE-${tag}-${++seq}`, status, payment, mode, total]
    )
  /** The store's day `back` days before today, as YYYY-MM-DD. */
  const day = async (back: number) =>
    (await sql<{ d: string }>(`SELECT to_char((NOW() AT TIME ZONE ${TZ})::date - $1::int, 'YYYY-MM-DD') AS d`, [back]))[0].d
  const monthStart = async () =>
    (await sql<{ d: string }>(`SELECT to_char(date_trunc('month', NOW() AT TIME ZONE ${TZ}), 'YYYY-MM-DD') AS d`))[0].d

  const onDashboard = async (range: '7d' | '30d' | 'month'): Promise<Figures> => {
    const { kpis } = await dashboard.getDashboardAnalytics(range)
    return { revenue: kpis.revenue, orders: kpis.orders, average: kpis.aov }
  }
  const onOverview = async (from: string, to: string) => {
    const res = await overviewGet(await apiRequest('GET', `http://localhost/api/admin/orders/overview?from=${from}&to=${to}`))
    expect(res.status).toBe(200)
    return (await res.json()).kpis.current as { placed: number; value: number; paidValue: number; aov: number | null }
  }
  const onFinance = async (from: string, to: string) => {
    const res = await financeGet(await apiRequest('GET', `http://localhost/api/admin/financial/overview?from=${from}&to=${to}`))
    expect(res.status).toBe(200)
    return (await res.json()).current as { revenue: number; orders: number }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    dashboard = await import('@/lib/queries/dashboard')
    overviewGet = (await import('@admin/app/api/(admin)/admin/orders/overview/route')).GET as any
    financeGet = (await import('@admin/app/api/(admin)/admin/financial/overview/route')).GET as any
  }, 180_000)
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query('TRUNCATE orders CASCADE')
    await c.query('TRUNCATE cash_sales CASCADE')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(async () => {
    await endPool()
  })

  for (const tz of ['Asia/Kolkata', 'Europe/Berlin']) {
    it(`${tz}: the same store days give the same paid revenue and orders on the dashboard and the overview`, async () => {
      await sql(`DELETE FROM site_settings WHERE key = 'store_time_zone'`)
      await sql(`INSERT INTO site_settings (key, value) VALUES ('store_time_zone', $1)`, [tz])
      await order(0, '00:10:00', 'confirmed', 'paid', 1200)
      await order(-1, '18:00:00', 'delivered', 'paid', 800)
      await order(-10, '09:00:00', 'pending', 'unpaid', 500, 'cod')
      await order(-12, '12:00:00', 'cancelled', 'unpaid', 300)
      await order(-15, '12:00:00', 'cancelled', 'paid', 400)
      await order(-18, '12:00:00', 'cancel_rejected', 'paid', 100)
      await order(-20, '12:00:00', 'draft', 'paid', 5000)
      await order(-25, '12:00:00', 'returned', 'refunded', 700)
      await order(-29, '00:30:00', 'confirmed', 'paid', 600)
      await order(-30, '23:30:00', 'confirmed', 'paid', 900)
      await sql(
        `INSERT INTO cash_sales (sale_number, subtotal, total_amount, created_at) VALUES ($1, 250, 250, ${storeTime(-2, '11:00:00')})`,
        [`AGREE-CS-${tag}-${++seq}`]
      )
      const today = await day(0)

      // 30 days: paid revenue 1200 + 800 + 400 + 100 + 600 over 8 orders (the draft and day 30 left out), 5 of them paid.
      const ranges: [('7d' | '30d' | 'month'), string][] = [['30d', await day(29)], ['7d', await day(6)], ['month', await monthStart()]]
      for (const [range, from] of ranges) {
        const d = await onDashboard(range)
        const o = await onOverview(from, today)
        expect([d.revenue, d.orders], `${range} from ${from}`).toEqual([o.paidValue, o.placed])
      }
      expect(await onDashboard('30d')).toEqual({ revenue: 3100, orders: 8, average: 620 })
      // The overview's average is the order value of the orders not cancelled (paid or not), over those orders.
      expect(await onOverview(await day(29), today)).toMatchObject({ placed: 8, paidValue: 3100, value: 3900, aov: 650 })
      // Finance counts P&L sales: paid and live, or refunded (its refund comes off on its own day), and paid cash sales;
      // a cancelled order still paid waits for its refund, one whose cancellation was refused is a sale like any other.
      expect(await onFinance(await day(29), today)).toMatchObject({ revenue: 3650, orders: 6 })
    })
  }
})
