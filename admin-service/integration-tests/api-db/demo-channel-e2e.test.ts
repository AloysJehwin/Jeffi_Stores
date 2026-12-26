// @vitest-environment node
//
// DB-backed (jeffi_test), end to end: a channel known only from its description and its kit (the made-up "demo",
// tests/helpers) against a fake seller API, through the shared routes. Connect, list, stock and prices, an order by
// push and one by poll, both take stock, one ships with the channel's label and one with the store's courier, both
// are delivered, one comes back, and the payout lands on both.
import '../../../packages/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../../../packages/store-core/integration-tests/db/harness'
import { apiRequest, endPool, makeAdminSession } from '../../../packages/store-core/integration-tests/db/helpers'
import { DEMO_APP, registerDemoKit, startDemoServer, type DemoOrder, type DemoServer } from '../../../packages/store-core/tests/helpers/demo-market'

const m = vi.hoisted(() => ({ later: [] as (() => Promise<unknown>)[] }))
// A stand-in may be built before this file's imports run: it registers the channel before loading what reads it.
vi.mock('@/lib/auth/plan-gate', async importOriginal => {
  await import('../../../packages/store-core/tests/helpers/demo-channel')
  return { ...(await importOriginal<object>()), currentTenantPlanGate: async () => ({ allowed: true, plan: 'pro', upgradeRequired: null }) }
})
// The stock push an order event sets off runs in the background; the test pushes when it wants to.
vi.mock('@/lib/marketplace/stock', async importOriginal => {
  await import('../../../packages/store-core/tests/helpers/demo-channel')
  return { ...(await importOriginal<object>()), pushStockAfterOrderEvent: vi.fn() }
})
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<object>()), after: (job: () => Promise<unknown>) => void m.later.push(job) }))

process.env.SOCIAL_TOKEN_ENC_KEY ||= 'ab'.repeat(32)
process.env.CRON_SECRET = 'demo-cron'

type Handler = (req: any, route: { params: Promise<Record<string, string>> }) => Promise<Response>

describe.skipIf(!API_DB_ENABLED)('a new sales channel end to end (real DB, fake seller API)', () => {
  let db: typeof import('@/lib/shared/db')
  let api: DemoServer
  let sid = ''
  const tag = uniqueSuffix()
  const sku = `demo-tee-${tag}`
  const ids = { product: '', a: '', b: '' }
  const r: Record<string, { GET?: Handler; POST?: Handler }> = {}
  const channel = { params: Promise.resolve({ channel: 'demo' }) }

  const admin = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
    const route = r[path.split('?')[0].replace(/\/[0-9a-f-]{36}\//, '/[id]/')]
    const req = await apiRequest(method, `http://localhost/api/admin/marketplaces/demo/${path}`, { sid, body })
    return route[method]!(req, { params: Promise.resolve({ channel: 'demo', id: path.match(/[0-9a-f-]{36}/)?.[0] ?? '' }) })
  }
  const push = async (events: unknown[], token: string) => {
    const req = await apiRequest('POST', 'http://localhost/api/webhooks/marketplaces/demo', { body: { events }, headers: { 'x-push-token': token } })
    const res = await r.webhook.POST!(req, channel)
    for (const job of m.later.splice(0)) await job()
    return res
  }
  const sync = async () => {
    const req = await apiRequest('GET', 'http://localhost/api/cron/marketplace-sync/demo', { headers: { authorization: 'Bearer demo-cron' } })
    return r.cron.GET!(req, channel)
  }
  const stockLeft = async () => Number((await db.queryOne<{ q: number }>(`SELECT inventory_quantity AS q FROM products WHERE id = $1`, [ids.product]))!.q)
  const order = (id: string) =>
    db.queryOne<{ id: string; status: string; logistics: string; stock_state: string; order_id: string }>(
      `SELECT id, status, logistics, stock_state, order_id FROM marketplace_orders WHERE channel = 'demo' AND external_order_id = $1`,
      [id]
    )
  const demoOrder = (id: string, status: DemoOrder['status'], shipBy: DemoOrder['shipBy'], at: string, more: Partial<DemoOrder> = {}): DemoOrder => ({
    id,
    status,
    updatedAt: at,
    placedAt: '2026-12-20T10:00:00.000Z',
    shipBy,
    buyer: { country: 'DE', city: 'Berlin', postcode: '10115' },
    items: [{ lineId: `${id}-1`, sku, qty: 1, price: 500 }],
    ...more,
  })
  let token = ''

  beforeAll(async () => {
    requireTestDb()
    api = await startDemoServer()
    registerDemoKit(api)
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    r.connection = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/connection/route')
    r['listings/submit'] = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/listings/submit/route')
    r.stock = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/stock/route')
    r.prices = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/prices/route')
    r['orders/action'] = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/orders/action/route')
    r['orders/[id]/document'] = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/orders/[id]/document/route')
    r.manifest = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/manifest/route')
    r['returns/action'] = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/returns/action/route')
    r['settlements/pull'] = await import('@admin/app/api/(admin)/admin/marketplaces/[channel]/settlements/pull/route')
    r.cron = await import('@admin/app/api/(internal)/cron/marketplace-sync/[channel]/route')
    // The shop's webhook route hands its request to this and nothing more (storefront-service/tests has its own test).
    const { handleMarketplacePush } = await import('@/lib/marketplace/push-handler')
    r.webhook = { POST: req => handleMarketplacePush('demo' as never, req as Request, { later: job => void m.later.push(job as () => Promise<unknown>) }) }
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['demo:read', 'demo:write', 'demo_orders:write'], 'admin'))
    ids.product = (await db.queryOne<{ id: string }>(
      `INSERT INTO products (sku, name, slug, base_price, mrp, inventory_quantity, description) VALUES ($1, 'Demo tee', $1, 500, 700, 10, 'A plain tee') RETURNING id::text`,
      [sku]
    ))!.id
  })

  afterAll(async () => {
    const orderIds = (await db.queryMany<{ order_id: string }>(`SELECT order_id::text FROM marketplace_orders WHERE channel = 'demo' AND order_id IS NOT NULL`)).map(o => o.order_id)
    for (const t of ['marketplace_settlement_lines', 'marketplace_settlements', 'marketplace_returns', 'marketplace_shipments', 'marketplace_order_items', 'marketplace_orders', 'marketplace_webhook_events', 'marketplace_listing_tasks', 'marketplace_listings', 'marketplace_inventory_state', 'channel_sync_log', 'channel_change_log', 'channel_alerts'])
      await db.query(`DELETE FROM ${t} WHERE channel = 'demo'`).catch(e => console.error(t, e.message))
    if (orderIds.length) {
      await db.query(`DELETE FROM admin_notifications WHERE entity_id = ANY($1::text[])`, [orderIds]).catch(() => {})
      await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds]).catch(e => console.error('orders', e.message))
    }
    await db.query(`DELETE FROM site_settings WHERE key LIKE 'demo\\_%'`).catch(() => {})
    await db.query(`DELETE FROM tenant_integration_credentials WHERE provider = 'demo_seller'`).catch(() => {})
    await db.query(`DELETE FROM products WHERE id = $1`, [ids.product]).catch(e => console.error('products', e.message))
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await api?.close()
    await endPool()
    await (globalThis as any).__cpPool?.end?.().catch(() => {})
  })

  it('connects on the store\'s own app keys and keeps the token the channel gave', async () => {
    const res = await admin('POST', 'connection', { mode: 'live', fields: DEMO_APP })
    const body = await res.json()
    expect([res.status, body.error]).toEqual([200, undefined])
    token = body.pushToken
    expect(token).toBeTruthy()
    expect(api.callsTo('/oauth/token')[0].body).toMatchObject({ grant_type: 'client_credentials', client_id: 'demo-app' })
    const { resolveMarketplaceCreds } = await import('@/lib/integrations/resolve')
    expect(await resolveMarketplaceCreds('demo' as never)).toMatchObject({ mode: 'live', fields: DEMO_APP, session: { access_token: 'at-1', refresh_token: 'rt-1' } })
  })

  it('lists the product by API; the next sync finds it live and sends its stock', async () => {
    const res = await admin('POST', 'listings/submit', { keys: [`${ids.product}::`] })
    const body = await res.json()
    expect([res.status, body.error, body.submitted, body.skipped]).toEqual([200, undefined, 1, []])
    expect(api.callsTo('/v1/listings', 'POST')[0].body.rows[0]).toMatchObject({ sku })
    expect((await sync()).status).toBe(200)
    expect(await db.queryOne(`SELECT status, marketplace_sku FROM marketplace_listings WHERE channel = 'demo' AND product_id = $1`, [ids.product])).toEqual({ status: 'live', marketplace_sku: sku })
    expect(api.callsTo('/v1/inventory').map(c => c.body.items)).toEqual([[expect.objectContaining({ sku, quantity: 10 })]])
  })

  it("pushes stock again only when it changed, and a price once it differs from the listing's", async () => {
    const res = await admin('POST', 'stock')
    expect([res.status, (await res.json()).counts]).toEqual([200, expect.objectContaining({ changed: 0 })])
    expect(api.callsTo('/v1/inventory')).toHaveLength(1)
    expect((await admin('POST', 'prices')).status).toBe(200)
    expect(api.callsTo('/v1/prices')).toHaveLength(0)
    await db.query(`UPDATE products SET base_price = 450 WHERE id = $1`, [ids.product])
    expect((await admin('POST', 'prices')).status).toBe(200)
    expect(api.callsTo('/v1/prices').map(c => c.body.items)).toEqual([[expect.objectContaining({ sku, price: 450, mrp: 700, currency: expect.any(String) })]])
    expect(await db.queryOne(`SELECT listed_price::float8 AS price, listed_mrp::float8 AS mrp FROM marketplace_listings WHERE channel = 'demo' AND product_id = $1`, [ids.product])).toEqual({ price: 450, mrp: 700 })
    await admin('POST', 'prices')
    expect(api.callsTo('/v1/prices')).toHaveLength(1)
  })

  it('sends no price for a product the store took off the channel', async () => {
    await db.query(`INSERT INTO channel_products (channel, product_id, listed) VALUES ('demo', $1, false)`, [ids.product])
    await db.query(`UPDATE products SET base_price = 460 WHERE id = $1`, [ids.product])
    expect((await admin('POST', 'prices')).status).toBe(200)
    expect(api.callsTo('/v1/prices')).toHaveLength(1)
    await db.query(`DELETE FROM channel_products WHERE channel = 'demo' AND product_id = $1`, [ids.product])
    await db.query(`UPDATE products SET base_price = 450 WHERE id = $1`, [ids.product])
  })

  it('takes an order by push and one by poll, acknowledges the polled one, and both take stock once accepted', async () => {
    const pushed = await push([{ id: 'ev-1', type: 'ping' }, { id: 'ev-2', type: 'order', order: demoOrder('A1', 'NEW', 'demo', '2026-12-20T10:00:00.000Z') }], token)
    expect(pushed.status).toBe(200)
    expect(await push([], 'wrong-token').then(x => x.status)).toBe(401)
    api.feed.push(demoOrder('B1', 'NEW', 'seller', new Date().toISOString()))
    expect((await sync()).status).toBe(200)
    expect(api.callsTo('/v1/orders/ack')[0]?.body).toEqual({ ids: ['B1'] })
    const a = (await order('A1'))!
    const b = (await order('B1'))!
    expect([a.status, a.logistics, b.status, b.logistics]).toEqual(['created', 'marketplace', 'created', 'self'])
    ids.a = a.id
    ids.b = b.id
    expect(await db.queryOne(`SELECT status FROM marketplace_webhook_events WHERE channel = 'demo' AND event_key = 'ev-1'`)).toEqual({ status: 'done' })
    const res = await admin('POST', 'orders/action', { action: 'accept', ids: [ids.a, ids.b] })
    expect((await res.json()).done).toBe(2)
    expect(api.callsTo(/\/v1\/orders\/(A1|B1)\/accept/)).toHaveLength(2)
    expect(await stockLeft()).toBe(8)
  })

  it("ships one with the channel's label and manifest, and one with the store's own courier", async () => {
    for (const action of ['pack', 'ready_to_dispatch']) {
      const res = await admin('POST', 'orders/action', { action, ids: [ids.a] })
      expect([action, (await res.json()).done]).toEqual([action, 1])
    }
    expect(await db.queryOne(`SELECT packet_id, tracking_number, courier FROM marketplace_shipments WHERE channel = 'demo' AND marketplace_order_id = $1`, [ids.a])).toEqual({
      packet_id: 'PKT-A1',
      tracking_number: 'DXA1',
      courier: 'Demo Express',
    })
    const label = await admin('GET', `orders/${ids.a}/document?kind=label`)
    expect([label.status, label.headers.get('content-type')]).toEqual([200, 'application/pdf'])
    expect((await admin('POST', 'manifest', { ids: [ids.a] })).status).toBe(200)
    expect(api.callsTo('/v1/manifests')[0]?.body).toEqual({ packets: ['PKT-A1'] })
    const shipped = await admin('POST', 'orders/action', { action: 'ship', ids: [ids.b], tracking: { courier: 'Own Courier', trackingNumber: 'OWN-1' } })
    expect((await shipped.json()).done).toBe(1)
    expect(api.callsTo('/v1/orders/B1/ship')[0].body).toEqual({ courier: 'Own Courier', trackingNumber: 'OWN-1' })
    expect((await order('B1'))!.status).toBe('shipped')
  })

  it('is delivered: by the channel for one, marked here for the other', async () => {
    const at = (min: number) => new Date(Date.parse('2026-12-21T10:00:00.000Z') + min * 60_000).toISOString()
    const ship = { packetId: 'PKT-A1', trackingNumber: 'DXA1', courier: 'Demo Express' }
    await push([{ id: 'ev-3', type: 'order', order: demoOrder('A1', 'SHIPPED', 'demo', at(0), { shipment: ship }) }], token)
    await push([{ id: 'ev-4', type: 'order', order: demoOrder('A1', 'DELIVERED', 'demo', at(60), { shipment: ship }) }], token)
    expect((await order('A1'))!.status).toBe('delivered')
    const res = await admin('POST', 'orders/action', { action: 'mark_delivered', ids: [ids.b] })
    expect((await res.json()).done).toBe(1)
    expect(api.callsTo('/v1/orders/B1/deliver')).toHaveLength(1)
    expect((await order('B1'))!.status).toBe('delivered')
    expect(await stockLeft()).toBe(8)
  })

  it('takes a return back into stock once it passes the check', async () => {
    const back = { id: 'R1', type: 'customer' as const, status: 'initiated' as const, reason: 'Too small', lineIds: ['A1-1'], refund: 500 }
    await push([{ id: 'ev-5', type: 'order', order: demoOrder('A1', 'RETURNED', 'demo', '2026-12-23T10:00:00.000Z', { return: back }) }], token)
    const ret = (await db.queryOne<{ id: string; status: string }>(`SELECT id, status FROM marketplace_returns WHERE channel = 'demo' AND external_return_id = 'R1'`))!
    expect(ret.status).toBe('initiated')
    for (const action of ['receive', 'qc_pass']) {
      const res = await admin('POST', 'returns/action', { id: ret.id, action })
      expect([action, res.status]).toEqual([action, 200])
    }
    expect(api.callsTo(/\/v1\/returns\/R1\//).map(c => c.path)).toEqual(['/v1/returns/R1/receive', '/v1/returns/R1/qc_pass'])
    expect(await stockLeft()).toBe(9)
  })

  it('pulls the payout and puts each line on its order', async () => {
    const day = new Date().toISOString().slice(0, 10)
    api.payouts.push(
      { ref: 'PAY-1', orderId: 'A1', type: 'sale', gross: 500, commission: 50, fees: 10, tax: 0, net: 440, postedOn: day },
      { ref: 'PAY-1', orderId: 'A1', type: 'refund', gross: -500, commission: -50, fees: 0, tax: 0, net: -450, postedOn: day },
      { ref: 'PAY-1', orderId: 'B1', type: 'sale', gross: 500, commission: 50, fees: 10, tax: 0, net: 440, postedOn: day }
    )
    const res = await admin('POST', 'settlements/pull')
    expect(res.status).toBe(200)
    const lines = await db.queryMany<{ external_order_id: string; net: number; matched: boolean }>(
      `SELECT external_order_id, net_amount::float8 AS net, marketplace_order_id IS NOT NULL AS matched FROM marketplace_settlement_lines WHERE channel = 'demo' ORDER BY external_order_id, net`
    )
    expect(lines).toEqual([
      { external_order_id: 'A1', net: -450, matched: true },
      { external_order_id: 'A1', net: 440, matched: true },
      { external_order_id: 'B1', net: 440, matched: true },
    ])
  })
})
