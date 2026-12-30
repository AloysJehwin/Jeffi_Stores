// @vitest-environment node
//
// DB-backed (jeffi_test): the places the dashboard, the Orders overview and the Customers overview rank. An Indian store
// ranks states; a German one, whose addresses name no state, ranks towns (never one "Unknown" row). Rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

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
  requireAdminScope: async () => ({ id: 'places-admin', role: 'manager', scopes: ['orders:read', 'customers:read'] }),
}))

const TZ = '(SELECT public.store_tz())'

describe.skipIf(!API_DB_ENABLED)('top places by the store country (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let dashboard: typeof import('@/lib/queries/dashboard')
  let resetRegion: () => void
  let ordersGet: (req: any) => Promise<Response>
  let customersGet: (req: any) => Promise<Response>
  let c: PoolClient
  const tag = uniqueSuffix()
  let seq = 0

  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const store = async (country: string, currency: string, zone: string) => {
    await sql(`DELETE FROM site_settings WHERE key IN ('store_country', 'store_currency', 'store_time_zone')`)
    await sql(`INSERT INTO site_settings (key, value) VALUES ('store_country', $1), ('store_currency', $2), ('store_time_zone', $3)`, [country, currency, zone])
    resetRegion()
  }
  const order = (city: string, state: string, total: number, email: string) =>
    sql(
      `INSERT INTO orders (order_number, status, payment_status, payment_mode, subtotal, total_amount, source, customer_email,
                           shipping_address_snapshot, created_at)
       VALUES ($1, 'confirmed', 'paid', 'card', $2, $2, 'online', $3, jsonb_build_object('city', $4::text, 'state', $5::text),
               (date_trunc('day', NOW() AT TIME ZONE ${TZ}) + TIME '00:30') AT TIME ZONE ${TZ})`,
      [`PLACE-${tag}-${++seq}`, total, email, city, state]
    )
  const today = async () => (await sql<{ d: string }>(`SELECT to_char((NOW() AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD') AS d`))[0].d
  const get = async (route: (req: any) => Promise<Response>, path: string) => {
    const d = await today()
    const res = await route(await apiRequest('GET', `http://localhost/api/admin/${path}/overview?from=${d}&to=${d}`))
    expect(res.status).toBe(200)
    return res.json()
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    dashboard = await import('@/lib/queries/dashboard')
    resetRegion = (await import('@/lib/region/store-region-server')).invalidateStoreRegionCache
    ordersGet = (await import('@admin/app/api/(admin)/admin/orders/overview/route')).GET as any
    customersGet = (await import('@admin/app/api/(admin)/admin/customers/overview/route')).GET as any
  }, 180_000)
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
    resetRegion()
  })
  afterAll(async () => {
    await endPool()
  })

  it('an Indian store ranks its states everywhere', async () => {
    await store('IN', 'INR', 'Asia/Kolkata')
    await order('Pune', 'Maharashtra', 500, 'a@example.com')
    await order('Mumbai', 'Maharashtra', 400, 'b@example.com')
    await order('Chennai', 'Tamil Nadu', 300, 'c@example.com')

    const { insights } = await dashboard.getDashboardAnalytics('today')
    expect(insights.topStates.map(s => [s.state, s.orders])).toEqual([['Maharashtra', 2], ['Tamil Nadu', 1]])

    const o = await get(ordersGet, 'orders')
    expect(o.byTown).toBe(false)
    expect(o.byState.map((r: { state: string; orders: number }) => [r.state, r.orders])).toEqual([['Maharashtra', 2], ['Tamil Nadu', 1]])

    const cu = await get(customersGet, 'customers')
    expect(cu.by_town).toBe(false)
    expect(cu.top_states.map((r: { state: string; orders: number }) => [r.state, r.orders])).toEqual([['Maharashtra', 2], ['Tamil Nadu', 1]])
  })

  it('a German store, whose addresses name no state, ranks its towns', async () => {
    await store('DE', 'EUR', 'Europe/Berlin')
    await order('Berlin', '', 50, 'a@example.com')
    await order('Berlin', '', 40, 'b@example.com')
    await order('München', '', 30, 'c@example.com')

    const { insights } = await dashboard.getDashboardAnalytics('today')
    expect(insights.topStates).toEqual([])
    expect(insights.topCities.map(s => [s.city, s.orders])).toEqual([['Berlin', 2], ['München', 1]])

    const o = await get(ordersGet, 'orders')
    expect(o.byTown).toBe(true)
    expect(o.byState.map((r: { state: string; orders: number }) => [r.state, r.orders])).toEqual([['Berlin', 2], ['München', 1]])

    const cu = await get(customersGet, 'customers')
    expect(cu.by_town).toBe(true)
    expect(cu.top_states.map((r: { state: string; orders: number }) => [r.state, r.orders])).toEqual([['Berlin', 2], ['München', 1]])
  })
})
