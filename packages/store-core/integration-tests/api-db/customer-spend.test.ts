// @vitest-environment node
//
// DB-backed (jeffi_test): what a customer spent, and which segment that makes them, is one figure in the CRM, the
// customers list (sort, filter, export), the customer page, the audiences and the assistant. In a transaction rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { buildWhere, exportQuery, normalizeQuery } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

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

const N = (v: unknown) => Number(v)

describe.skipIf(!API_DB_ENABLED)('what a customer spent, everywhere (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let c: PoolClient
  const tag = uniqueSuffix()
  let seq = 0
  let lina = ''
  let omar = ''
  let ida = ''

  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows
  const customer = async (name: string, type = 'customer') =>
    (await sql(`INSERT INTO users (email, first_name, user_type, is_active) VALUES ($1, $2, $3, true) RETURNING id`, [`${name}-${tag}@jeffi.test`, name, type]))[0].id as string
  const order = (userId: string, total: number, status: string, payment: string, daysAgo = 5) =>
    sql(
      `INSERT INTO orders (order_number, user_id, status, payment_status, subtotal, total_amount, source, created_at)
       VALUES ($1, $2, $3, $4, $5, $5, 'online', NOW() - make_interval(days => $6))`,
      [`SPEND-${tag}-${++seq}`, userId, status, payment, total, daysAgo]
    )

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  }, 180_000)
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query('TRUNCATE orders CASCADE')
    tx.client = c
    // Lina: 30,000 and 6,000 (cash collected) kept. The rest was cancelled, sent back, is unpaid or is no order yet.
    lina = await customer('Lina')
    await order(lina, 30000, 'delivered', 'paid')
    await order(lina, 6000, 'delivered', 'cod_collected')
    await order(lina, 40000, 'cancelled', 'paid')
    await order(lina, 40000, 'cancelled', 'refunded')
    await order(lina, 9000, 'returned', 'refunded')
    await order(lina, 8000, 'returned', 'paid')
    await order(lina, 7000, 'confirmed', 'unpaid', 2)
    await order(lina, 30000, 'draft', 'paid', 1)
    // Omar cancelled everything he ordered.
    omar = await customer('Omar')
    for (let i = 0; i < 5; i++) await order(omar, 20000, 'cancelled', i % 2 ? 'paid' : 'refunded')
    // Ida is a business with five paid orders.
    ida = await customer('Ida', 'business')
    for (let i = 0; i < 5; i++) await order(ida, 12000, 'delivered', 'paid')
    await sql(
      `INSERT INTO business_profiles (user_id, company_name, gst_number, industry, business_address) VALUES ($1, 'Ida Trading', $2, 'Tools', 'Hall 1')`,
      [ida, `TAX${seq}`]
    )
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  const people = () => [lina, omar, ida]

  it('counts paid and collected orders that stand, on the list, its filter, sort and export', async () => {
    const { queryCustomers } = await import('@/lib/queries/customers')
    const { CUSTOMERS_ENTITY } = await import('@/lib/filters/entities/customers')
    const list = async (params: Record<string, string>, sort?: string, dir?: string) =>
      (await queryCustomers(normalizeQuery(CUSTOMERS_ENTITY, params), { limit: 500, sort, dir })).customers.filter((r: any) => people().includes(r.id))
    const byId = Object.fromEntries((await list({})).map((r: any) => [r.id, [N(r.order_count), N(r.lifetime_value)]]))
    expect(byId).toEqual({ [lina]: [5, 36000], [omar]: [0, 0], [ida]: [5, 60000] })

    expect((await list({}, 'lifetime_value', 'desc')).map((r: any) => r.id)).toEqual([ida, lina, omar])
    expect((await list({}, 'lifetime_value', 'asc')).map((r: any) => r.id)).toEqual([omar, lina, ida])
    expect((await list({ lifetime_value_min: '36000' })).map((r: any) => r.id).sort()).toEqual([lina, ida].sort())
    expect((await list({ lifetime_value_min: '36001' })).map((r: any) => r.id)).toEqual([ida])
    expect((await list({ segment: 'vip' })).map((r: any) => r.id)).toEqual([ida])
    expect((await list({ segment: 'loyal' })).map((r: any) => r.id)).toEqual([ida])
    expect((await list({ segment: 'lead' })).map((r: any) => r.id)).toEqual([omar])

    const q = exportQuery(CUSTOMERS_ENTITY, normalizeQuery(CUSTOMERS_ENTITY, {}), { limit: 10, ids: people() })!
    const cells = Object.fromEntries((await sql(q.sql, q.params)).map(r => [r.name, [N(r.orders), N(r.lifetime_value), !!r.last_order]]))
    expect(cells).toEqual({ Lina: [5, 36000, true], Omar: [0, 0, false], Ida: [5, 60000, true] })
  })

  it('says the same on the customer page, and averages over the orders in the sum', async () => {
    const { getCustomerById } = await import('@/lib/queries/customers')
    const page = await getCustomerById(lina)
    expect([page.total_orders, page.lifetime_value, page.paid_orders, page.average_order, page.listed_orders, page.days_since_last_order]).toEqual([5, 36000, 2, 18000, 7, 2])
    expect(page.segments).not.toContain('vip')
    const none = await getCustomerById(omar)
    expect([none.total_orders, none.lifetime_value, none.average_order, none.last_order_at]).toEqual([0, 0, null, null])
    expect(none.segments).toContain('lead')
    expect(none.segments).not.toContain('vip')
  })

  it('agrees with the CRM, its segments and its top customers', async () => {
    const { getCrmOverview } = await import('@/lib/crm/overview-query')
    const { getCrmDashboardData } = await import('@/lib/shared/admin-crm')
    const { getCrmInsights } = await import('@/lib/shared/crm-insights')
    const { getCustomerSegments } = await import('@/lib/queries/analytics')
    const { queryCustomers } = await import('@/lib/queries/customers')
    const { CUSTOMERS_ENTITY } = await import('@/lib/filters/entities/customers')
    const day = async (back: number) => (await sql(`SELECT to_char((NOW() AT TIME ZONE public.store_tz())::date - $1::int, 'YYYY-MM-DD') AS d`, [back]))[0].d as string
    const crm = await getCrmOverview({ from: await day(29), to: await day(0) })
    expect(Object.fromEntries(crm.topCustomers.map(t => [t.id, t.ltv]))).toEqual({ [lina]: 36000, [ida]: 60000 })
    expect(crm.current.revenue).toBe(96000)

    const older = await getCrmDashboardData('00000000-0000-0000-0000-000000000000')
    expect([older.segments.vip, older.segments.loyal]).toEqual([1, 1])
    const chart = Object.fromEntries((await getCustomerSegments()).map(s => [s.label, s.value]))
    expect([chart.VIP, chart.Loyal]).toEqual([1, 1])
    // The chart's shares are of the list's customers, so it counts the same people: no service account.
    await customer('Robot', 'service_account')
    const { customers } = await queryCustomers(normalizeQuery(CUSTOMERS_ENTITY, { segment: 'lead' }), { limit: 5000 })
    expect((await getCustomerSegments()).find(s => s.label === 'Lead')!.value).toBe(customers.length)
    const insights = await getCrmInsights({ range: '30d', segment: 'all' })
    expect([insights.economics.totalValue, insights.economics.paidOrders]).toEqual([96000, 7])
  })

  it('picks the same people for a campaign, and tells the assistant and the B2B list the same figures', async () => {
    const { resolveAudience } = await import('@/lib/shared/email-campaigns')
    const picked = async (segment: string) => (await resolveAudience('segment', { segment })).map(r => r.user_id).filter(id => people().includes(id))
    expect(await picked('vip')).toEqual([ida])
    expect(await picked('loyal')).toEqual([ida])

    const { TOOLS } = await import('@/lib/admin-agent/tools')
    const said = (await TOOLS.find(t => t.name === 'get_customer')!.handler({ id: lina }, {} as any)) as Record<string, unknown>
    expect([N(said.total_orders), N(said.paid_orders), N(said.lifetime_value)]).toEqual([5, 2, 36000])

    const { collectProfileFacts } = await import('@/lib/shared/customer-conversations-ai')
    const facts = await collectProfileFacts(lina)
    expect([facts.orderCount, facts.lifetimeValue]).toEqual([5, 36000])

    const { B2B_ENTITY } = await import('@/lib/filters/entities/business-customers')
    await order(ida, 5000, 'confirmed', 'unpaid')
    const w = buildWhere(B2B_ENTITY, normalizeQuery(B2B_ENTITY, { ltv_min: '60001' }))
    expect(await sql(`SELECT bp.user_id FROM business_profiles bp ${w.where} AND bp.user_id = '${ida}'`, w.params)).toEqual([])
  })
})
