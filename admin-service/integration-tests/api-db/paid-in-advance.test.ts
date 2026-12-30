// @vitest-environment node
//
// DB-backed (jeffi_test): an order to be paid in advance (bank transfer, one of the store's own methods) is packed, counts
// as "to ship" and goes on to processing by itself only once its payment is approved. What goes out unpaid, on credit or
// against cash, stays as it was. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { buildWhere, normalizeQuery, type FilterEntity } from '@jeffi/list-filters'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// Every query runs in the case's transaction, one after the other: it is one client. A transaction of its own is a savepoint.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null, last: Promise.resolve() as Promise<unknown> }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const run = (client: PoolClient, sql: string, params?: unknown[]) => {
    const asked = tx.last.then(() => client.query(sql, params))
    tx.last = asked.catch(() => null)
    return asked
  }
  return {
    ...real,
    query: async (sql: string, params?: any[]) => (tx.client ? run(tx.client, sql, params) : real.query(sql, params)),
    queryOne: async (sql: string, params?: any[]) => (tx.client ? ((await run(tx.client, sql, params)).rows[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: any[]) => (tx.client ? (await run(tx.client, sql, params)).rows : real.queryMany(sql, params)),
    withTransaction: async (fn: (client: PoolClient) => Promise<unknown>) => {
      const client = tx.client
      if (!client) return real.withTransaction(fn)
      await run(client, 'SAVEPOINT own')
      try {
        const result = await fn(client)
        await run(client, 'RELEASE own')
        return result
      } catch (err) {
        await run(client, 'ROLLBACK TO own')
        throw err
      }
    },
  }
})
vi.mock('@/lib/auth/jwt', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/auth/jwt')>()),
  requireAdminScope: async () => ({ id: 'advance-admin', role: 'manager', scopes: ['orders:read'] }),
}))
// The document service numbers invoices, a courier books shipments.
const { numbered, booked } = vi.hoisted(() => ({ numbered: [] as string[], booked: [] as string[] }))
vi.mock('@/lib/documents/invoice', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/documents/invoice')>()),
  assignInvoiceNumber: async (_: unknown, orderId: string) => (numbered.push(orderId), `INV-${numbered.length}`),
}))
vi.mock('@/lib/shipping/create-shipment', () => ({
  createOrderShipment: async (orderId: string) => (booked.push(orderId), { ok: true, body: { awb: `AWB-${booked.length}` } }),
}))

const N = (v: unknown) => Number(v)

describe.skipIf(!API_DB_ENABLED)('orders to be paid in advance (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let c: PoolClient
  const tag = uniqueSuffix()
  let seq = 0
  let warehouse = ''
  let product = ''
  let user = ''

  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows
  const set = async (key: string, value: string) => {
    await sql(`DELETE FROM site_settings WHERE key = $1`, [key])
    await sql(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [key, value])
  }
  /** Two pieces ordered online five days ago. */
  const order = async (mode: string, payment: string, status = 'confirmed') => {
    const [{ id }] = await sql(
      `INSERT INTO orders (order_number, user_id, customer_name, status, payment_mode, payment_status, warehouse_id, subtotal, total_amount, source, created_at, updated_at)
       VALUES ($1, $2, 'Lena Vogel', $3, $4, $5, $6, 100, 100, 'online', NOW() - INTERVAL '5 days', NOW() - INTERVAL '5 days') RETURNING id`,
      [`ADVANCE-${tag}-${++seq}`, user, status, mode, payment, warehouse]
    )
    await sql(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'Mug', 2, 50, 100)`, [id, product])
    return id as string
  }
  const pay = (...ids: string[]) => sql(`UPDATE orders SET payment_status = 'paid' WHERE id = ANY($1::uuid[])`, [ids])

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  }, 180_000)
  beforeEach(async () => {
    const { invalidateSiteControlsCache } = await import('@/lib/catalog/site-controls')
    invalidateSiteControlsCache()
    numbered.length = booked.length = 0
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query('TRUNCATE orders CASCADE')
    await c.query(`UPDATE warehouses SET is_default = false WHERE is_default`)
    warehouse = (await sql(`INSERT INTO warehouses (name, code, is_default) VALUES ($1, $1, true) RETURNING id`, [`W-${tag}`]))[0].id
    product = (await sql(`INSERT INTO products (sku, name, slug, base_price, inventory_quantity) VALUES ($1, 'Mug', $1, 50, 20) RETURNING id`, [`advance-${tag}`]))[0].id
    user = (await sql(`INSERT INTO users (email, first_name) VALUES ($1, 'Lena') RETURNING id`, [`advance-${tag}@jeffi.test`]))[0].id
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
    ;(await import('@/lib/catalog/site-controls')).invalidateSiteControlsCache()
  })
  afterAll(endPool)

  it('come to the packing queue, the pick list and the bench once they are paid', async () => {
    const { packQueue, pickList } = await import('@/lib/packing/queue')
    const { openSession, loadBench } = await import('@/lib/packing/sessions')
    const queue = async () => Object.fromEntries((await packQueue(warehouse)).map(r => [r.id, r.isCod ? 'cash on delivery' : r.unpaid ? 'unpaid' : 'paid']))
    const toPick = async () => (await pickList(warehouse)).flatMap(b => b.items).reduce((sum, i) => sum + i.qty, 0)

    const paypal = await order('manual_method', 'pending')
    const transfer = await order('bank_transfer', 'failed')
    const card = await order('razorpay', 'paid')
    const cash = await order('cod', 'cod_pending')
    const credit = await order('manual', 'unpaid')
    expect(await queue()).toEqual({ [card]: 'paid', [cash]: 'cash on delivery', [credit]: 'unpaid' })
    expect(await toPick()).toBe(6)

    const waits = { status: 409, message: "This order is still waiting for its payment. Approve the payment on the order's page first, then pack it." }
    await expect(openSession(paypal, FIXTURES.adminId)).rejects.toMatchObject(waits)
    // Opened before, and left mid-pack. A sealed box is reached as before.
    await sql(`INSERT INTO pack_sessions (order_id, warehouse_id, status) VALUES ($1, $2, 'packing')`, [transfer, warehouse])
    await expect(openSession(transfer, FIXTURES.adminId)).rejects.toMatchObject(waits)
    await sql(`UPDATE pack_sessions SET status = 'packed' WHERE order_id = $1`, [transfer])
    expect(await openSession(transfer, FIXTURES.adminId)).toMatchObject({ created: false, session: { orderId: transfer } })
    await sql(`UPDATE pack_sessions SET status = 'packing' WHERE order_id = $1`, [transfer])

    await pay(paypal, transfer)
    expect(await queue()).toEqual({ [paypal]: 'paid', [transfer]: 'paid', [card]: 'paid', [cash]: 'cash on delivery', [credit]: 'unpaid' })

    const bench = async (id: string) => {
      const { order: o } = await loadBench((await openSession(id, FIXTURES.adminId)).session.id)
      return { isCod: o.isCod, unpaid: o.unpaid }
    }
    expect(await bench(paypal)).toEqual({ isCod: false, unpaid: false })
    expect(await bench(cash)).toEqual({ isCod: true, unpaid: false })
    expect(await bench(credit)).toEqual({ isCod: false, unpaid: true })
  })

  it('are to ship from then on, wherever that is counted', async () => {
    const { GET: overview } = await import('@admin/app/api/(admin)/admin/orders/overview/route')
    const { GET: sweep } = await import('@admin/app/api/(internal)/cron/sweep-auto-tasks/route')
    const { loadPackingStrip } = await import('@/lib/overviews/packing-slips')
    const { ORDERS_ENTITY } = await import('@/lib/filters/entities/orders')
    const { PACKING_ENTITY } = await import('@/lib/filters/entities/packing-slips')
    const { checkQuery, runQuery } = await import('@/lib/dashboards/run')
    const { collectBriefingData } = await import('@/lib/shared/daily-briefing')
    const { getDashboardInsights } = await import('@/lib/shared/dashboard-insights')

    const today = (await sql(`SELECT to_char((NOW() AT TIME ZONE public.store_tz())::date, 'YYYY-MM-DD') AS d`))[0].d as string
    const late = async (entity: FilterEntity<any>) => {
      const w = buildWhere(entity, normalizeQuery(entity, { late_to_ship: 'true' }), 1, { ctx: { handlingDays: 3 } })
      expect(w.params).toEqual([3])
      return N((await sql(`SELECT COUNT(*) AS n FROM orders o ${w.where}`, w.params))[0].n)
    }
    const counts = async () => {
      const page = await (await overview(await apiRequest('GET', `http://localhost/api/admin/orders/overview?from=${today}&to=${today}`))).json()
      const strip = (await loadPackingStrip({ from: today, to: today }, 3)).snapshot
      const asked = checkQuery({ series: [{ measure: 'orders.to_ship' }] }, { role: 'manager', scopes: ['orders:read'] }, today)
      const now = 'NOW()'
      return {
        overview: [page.snapshot.toShip, page.snapshot.lateToShip],
        slips: [strip.toPack, strip.late],
        lists: [await late(ORDERS_ENTITY), await late(PACKING_ENTITY)],
        dashboard: (await runQuery(asked, async (text, values) => sql(text, values))).series[0].total,
        mail: (await collectBriefingData()).to_ship?.count,
        home: (await getDashboardInsights({ startExpr: now, prevStartExpr: now, prevEndExpr: now }, { revenue: 0, revenuePrev: 0 })).attention.unshippedOver48h,
      }
    }
    const everywhere = (n: number) => ({ overview: [n, n], slips: [n, n], lists: [n, n], dashboard: n, mail: n, home: n })
    /** The orders staff are reminded to process. */
    const reminded = async () => {
      vi.stubEnv('CRON_SECRET', 'advance')
      const res = await sweep(await apiRequest('GET', 'http://localhost/api/cron/sweep-auto-tasks', { headers: { authorization: 'Bearer advance' } }))
      vi.unstubAllEnvs()
      expect(res.status).toBe(200)
      return (await sql(`SELECT source_ref_id::text AS id FROM tasks WHERE source_kind = 'process_confirmed'`)).map(r => r.id).sort()
    }

    const paypal = await order('manual_method', 'pending')
    const transfer = await order('bank_transfer', 'pending', 'processing')
    const cash = await order('cod', 'cod_pending')
    const credit = await order('manual', 'unpaid')
    expect(await counts()).toEqual(everywhere(2))
    expect(await reminded()).toEqual([cash, credit].sort())

    // The reminder counts its day from the last change, here still five days ago.
    await sql(`ALTER TABLE orders DISABLE TRIGGER update_orders_updated_at`)
    await pay(paypal, transfer)
    expect(await counts()).toEqual(everywhere(4))
    expect(await reminded()).toEqual([paypal, cash, credit].sort())
  }, 60_000)

  it('start processing with their payment where new orders do so by themselves', async () => {
    await set('order_default_status', 'processing')
    await set('feature_inventory_validation_enabled', 'true')
    await set('feature_auto_awb_enabled', 'true')
    const { afterOrderPlaced } = await import('@/lib/orders/placement')
    const { afterPaidByHand } = await import('@/lib/orders/awaits-payment')
    const statuses = async () => Object.fromEntries((await sql(`SELECT id, status FROM orders`)).map(r => [r.id, r.status]))
    const stock = async () => N((await sql(`SELECT inventory_quantity FROM products WHERE id = $1`, [product]))[0].inventory_quantity)

    const paypal = await order('manual_method', 'pending')
    const transfer = await order('bank_transfer', 'pending')
    const card = await order('razorpay', 'paid')
    const cash = await order('cod', 'cod_pending')
    for (const id of [paypal, transfer, card, cash]) await afterOrderPlaced(id)
    expect(await statuses()).toEqual({ [paypal]: 'confirmed', [transfer]: 'confirmed', [card]: 'processing', [cash]: 'processing' })
    expect([await stock(), numbered, booked]).toEqual([16, [card, cash], [card, cash]])

    // The approved proof comes back to the same place; a payment staff set to paid by hand goes there too.
    await pay(paypal)
    await afterOrderPlaced(paypal)
    await pay(transfer)
    await afterPaidByHand(transfer, { status: 'confirmed', payment_mode: 'bank_transfer' })
    expect(await statuses()).toEqual({ [paypal]: 'processing', [transfer]: 'processing', [card]: 'processing', [cash]: 'processing' })
    expect([await stock(), numbered, booked]).toEqual([12, [card, cash, paypal, transfer], [card, cash, paypal, transfer]])

    // Taken to processing by staff before the money came: only its shipment was still to be booked.
    const taken = await order('manual_method', 'pending', 'processing')
    await afterOrderPlaced(taken)
    expect(booked).not.toContain(taken)
    await pay(taken)
    await afterPaidByHand(taken, { status: 'processing', payment_mode: 'manual_method' })
    expect([await stock(), numbered.length, booked.at(-1)]).toEqual([12, 4, taken])

    // An order on credit isn't moved by its payment.
    const credit = await order('manual', 'unpaid')
    await pay(credit)
    await afterPaidByHand(credit, { status: 'confirmed', payment_mode: 'manual' })
    expect((await statuses())[credit]).toBe('confirmed')
  })
})
