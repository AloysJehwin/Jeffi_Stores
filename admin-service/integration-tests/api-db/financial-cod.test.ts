// @vitest-environment node
//
// DB-backed API tests (jeffi_test tier) — Finance → COD remittance. GET gates on financial:read,
// POST on financial:write and really flips cod_collected orders to paid (writes cod_remitted_at).
// Real authenticateAdmin→hasScope chain; real UPDATE verified by reading orders back.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, cleanupRows, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const uid = () => crypto.randomUUID()

describe.skipIf(!API_DB_ENABLED)('admin financial COD remittance (real DB)', () => {
  let GET: (req: any) => Promise<Response>
  let POST: (req: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let fullSid = ''
  let narrowSid = ''
  const sessionIds: string[] = []
  const base = 'http://localhost/api/admin/financial/cod-remittance'
  // A collected COD order the POST should remit, and a pending one it must leave alone.
  const collectedId = uid()
  const pendingId = uid()
  const march: string[] = []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    const route = await import('@admin/app/api/(admin)/admin/financial/cod-remittance/route')
    GET = route.GET as any
    POST = route.POST as any
    const f = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'); fullSid = f.sid; sessionIds.push(f.id)
    const nn = await makeAdminSession(auth, FIXTURES.adminId, ['dashboard:read'], 'manager'); narrowSid = nn.sid; sessionIds.push(nn.id)

    await db.query(
      `INSERT INTO orders (id, order_number, status, payment_status, payment_mode, subtotal, total_amount, delivered_at)
       VALUES ($1,$2,'delivered','cod_collected','cod',1000,1000, NOW()),
              ($3,$4,'delivered','cod_pending','cod',500,500, NOW())`,
      [collectedId, `COD-${collectedId.slice(0, 8)}`, pendingId, `COD-${pendingId.slice(0, 8)}`]
    )
  })

  afterAll(async () => {
    await cleanupRows(db, [{ table: 'orders', ids: [collectedId, pendingId, ...march] }])
    await db.query(`DELETE FROM auth_sessions WHERE id = ANY($1::uuid[])`, [sessionIds]).catch(() => {})
    await endPool()
  })

  it('GET 401 without a session', async () => {
    expect((await GET(await apiRequest('GET', base) as any)).status).toBe(401)
  })

  it('GET 403 for an admin lacking financial:read', async () => {
    expect((await GET(await apiRequest('GET', base, { sid: narrowSid }) as any)).status).toBe(403)
  })

  it('GET 200 returns the COD contract shape', async () => {
    const res = await GET(await apiRequest('GET', base, { sid: fullSid }) as any)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toHaveProperty('current')
    expect(Array.isArray(body.by_dim)).toBe(true)
    expect(Array.isArray(body.top)).toBe(true)
  })

  it('GET 400 on bad date range', async () => {
    const res = await GET(await apiRequest('GET', `${base}?from=2026-02-01&to=2026-01-01`, { sid: fullSid }) as any)
    expect(res.status).toBe(400)
  })

  it('POST 401 without a session', async () => {
    expect((await POST(await apiRequest('POST', base, { body: { orderIds: [collectedId] } }) as any)).status).toBe(401)
  })

  it('POST 403 for an admin lacking financial:write', async () => {
    const res = await POST(await apiRequest('POST', base, { sid: narrowSid, body: { orderIds: [collectedId] } }) as any)
    expect(res.status).toBe(403)
  })

  it('POST 400 when orderIds is missing/empty', async () => {
    const res = await POST(await apiRequest('POST', base, { sid: fullSid, body: { orderIds: [] } }) as any)
    expect(res.status).toBe(400)
  })

  it('POST remits a collected order and leaves a pending one', async () => {
    const res = await POST(
      await apiRequest('POST', base, { sid: fullSid, body: { orderIds: [collectedId, pendingId], payment_mode: 'cod', paid_on: '2019-07-04' } }) as any
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.marked).toBe(1) // only the cod_collected row qualifies

    const rows = await db.query<{ id: string; payment_status: string; cod_remitted_at: Date | null; paid_at: Date | null; paid_via: string | null }>(
      `SELECT id, payment_status, cod_remitted_at, paid_at, paid_via FROM orders WHERE id = ANY($1::uuid[])`,
      [[collectedId, pendingId]]
    )
    const byId = Object.fromEntries(rows.rows.map(r => [r.id, r]))
    // The day the courier paid, which is where Finance counts it.
    const day = new Date('2019-07-04T06:30:00Z')
    expect(byId[collectedId]).toMatchObject({ payment_status: 'paid', cod_remitted_at: day, paid_at: day, paid_via: 'cod' })
    expect(byId[pendingId].payment_status).toBe('cod_pending')
    expect(byId[pendingId].cod_remitted_at).toBeNull()
  })

  it('lists every order still going on, on the page and in the export, and the list adds up to the figures', async () => {
    const order = async (status: string, payment_status: string, total: number, days: { created?: string; delivered?: string; remitted?: string; paid?: string } = {}, copies = 1) => {
      const at = (day?: string) => (day ? `${day}T10:00:00Z` : null)
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO orders (order_number, status, payment_status, payment_mode, subtotal, total_amount, created_at, delivered_at, cod_remitted_at, paid_at)
         SELECT $1::text || i, $2, $3, 'cod', $4::numeric, $4::numeric, $5::timestamptz, $6::timestamptz, $7::timestamptz, $8::timestamptz FROM generate_series(1, $9::int) i RETURNING id`,
        [`COD-${uid().slice(0, 8)}-`, status, payment_status, total, at(days.created ?? '2018-03-02'), at(days.delivered), at(days.remitted), at(days.paid), copies]
      )
      march.push(...rows.map(r => r.id))
      return rows[0].id
    }
    const { getFinanceOverview } = await import('@/lib/finance/overview')
    const period = { from: '2018-03-01', to: '2018-03-31' }
    const waiting = async () => (await getFinanceOverview(period, { withGst: false })).cod
    const before = await waiting()

    await order('delivered', 'cod_collected', 10, { delivered: '2018-03-10' }, 60)
    await order('delivered', 'cod_collected', 5) // without a delivery day
    await order('shipped', 'cod_pending', 40)
    await order('delivered', 'paid', 100, { delivered: '2018-03-08', remitted: '2018-03-15' })
    await order('delivered', 'paid', 200, { delivered: '2018-03-09', paid: '2018-03-20' }) // marked paid by hand
    await order('delivered', 'paid', 1000, { delivered: '2018-03-30', remitted: '2018-04-02' })
    // No cash to wait for: cancelled, come back undelivered, returned (its refund is owed), refunded, failed.
    const gone = [
      await order('cancelled', 'cancelled', 2398),
      await order('returned', 'cod_pending', 300),
      await order('returned', 'cod_collected', 400, { delivered: '2018-03-03' }),
      await order('returned', 'refunded', 500, { delivered: '2018-03-04' }),
      await order('confirmed', 'failed', 600),
    ]

    const get = async (status = 'all') => (await GET(await apiRequest('GET', `${base}?from=${period.from}&to=${period.to}&status=${status}`, { sid: fullSid }) as any)).json()
    const page = await get()
    const by = (rows: { payment_status: string; total_amount: number }[]) =>
      ['cod_collected', 'cod_pending', 'paid'].map(key => {
        const of = rows.filter(r => r.payment_status === key)
        return { key, count: of.length, amount: of.reduce((sum, r) => sum + r.total_amount, 0) }
      })
    expect(page.by_dim).toEqual([{ key: 'cod_collected', count: 61, amount: 605 }, { key: 'cod_pending', count: 1, amount: 40 }, { key: 'paid', count: 2, amount: 300 }])
    expect(page.top).toHaveLength(64)
    expect(by(page.top)).toEqual(page.by_dim)
    expect(page.top.find((r: any) => r.total_amount === 200).cod_remitted_at).toMatch(/^2018-03-20/)
    expect((await get('cod_collected')).top).toHaveLength(61)
    const drawn = (key: string) => page.series.reduce((sum: number, p: any) => sum + p[key], 0)
    expect([drawn('collected'), drawn('remitted')]).toEqual([605 + 100 + 200 + 1000, 300])

    // The Overview waits for the same cash.
    const after = await waiting()
    expect([after.awaiting_remittance - before.awaiting_remittance, after.in_transit - before.in_transit]).toEqual([605, 40])
    const { attention } = await getFinanceOverview(period, { withGst: false })
    expect(attention.cod.some((r: any) => gone.includes(r.id))).toBe(false)

    const { COD_REMITTANCE_EXPORT } = await import('@/lib/export/definitions/financial')
    const { INDIA_REGION } = await import('@/lib/region/store-region')
    const sheets = await COD_REMITTANCE_EXPORT.sections({ range: period, filters: { status: ['cod_pending', 'cod_collected', 'paid'] }, region: INDIA_REGION } as any)
    const [orders, states] = sheets.map(s => s.rows as any[])
    expect(orders).toHaveLength(64)
    expect(orders.reduce((sum, r) => sum + r.total_amount, 0)).toBe(945)
    expect(states.reduce((sum, r) => sum + r.amount, 0)).toBe(945)
    expect(new Set(orders.map(r => r.status))).toEqual(new Set(['Collected, to remit', 'Pending delivery', 'Remitted']))

    // Nor can a page left open book them.
    const res = await POST(await apiRequest('POST', base, { sid: fullSid, body: { orderIds: gone } }) as any)
    expect(await res.json()).toMatchObject({ success: true, marked: 0 })
  })
})
