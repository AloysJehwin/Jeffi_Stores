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

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    q = await import('@/lib/queries/dashboard')
  })
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query('TRUNCATE orders CASCADE')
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
    })
  }
})
