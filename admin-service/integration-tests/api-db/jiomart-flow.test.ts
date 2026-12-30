// @vitest-environment node
//
// DB-backed: JioMart through a fake Fynd Konnect, from the listing to the payout. Listed → an order in, JioMart's stock
// down → accepted, our stock down → packed under our invoice number, label → a second order cancelled by the customer,
// JioMart's stock back → the first returned, one piece bad → the payout file read, to the paisa. Then the review's
// cases: the portal's report (item states, return rows, a later correction), one order under both numbers, orders
// before a change of connection, an undelivered parcel checked in here, a return first heard of when closed, the
// store's product choice, the finance overview.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import { fakeKonnect } from '../../../infra/shared/store-core/tests/lib/marketplace/jiomart/fake-konnect'

process.env.SOCIAL_TOKEN_ENC_KEY ??= '7'.repeat(64)
// Konnect takes five calls a second, so a step with many of them takes its time.
vi.setConfig({ testTimeout: 30_000 })

describe.skipIf(!API_DB_ENABLED)('JioMart from listing to payout (real DB, fake Konnect)', () => {
  let db: typeof import('@/lib/shared/db')
  let sync: typeof import('@/lib/marketplace/sync')
  let actions: typeof import('@/lib/marketplace/order-actions')
  let registry: typeof import('@/lib/marketplace/registry')
  let resolve: typeof import('@/lib/integrations/resolve')
  let fake: ReturnType<typeof fakeKonnect>
  const tag = uniqueSuffix()
  const sku = `DRILL-${tag}`
  const first = `J1-${tag}`
  const second = `J2-${tag}`
  let productId = ''
  const admin = { adminId: FIXTURES.adminId, email: 'owner@crm.test', role: 'admin', scopes: ['jiomart:read', 'jiomart:write', 'jiomart_orders:write'] } as any

  const stock = async () => Number((await db.queryOne<{ q: number }>(`SELECT inventory_quantity AS q FROM products WHERE id = $1`, [productId]))!.q)
  const market = (id: string) =>
    db.queryOne<{ id: string; status: string; order_id: string | null; stock_state: string }>(`SELECT id, status, order_id, stock_state FROM marketplace_orders WHERE channel = 'jiomart' AND external_order_id = $1`, [id])
  const later = (id: string, status: string) => {
    const o = fake.orders.get(id)!
    Object.assign(o, { orderStatus: status, updatedAt: new Date(Date.parse(o.updatedAt ?? o.orderDate) + 3_600_000).toISOString() })
  }
  const act = async (id: string, action: 'accept' | 'pack' | 'ready_to_dispatch') => {
    const m = await market(id)
    const [t] = await actions.loadActionTargets('jiomart', [m!.id])
    const creds = await resolve.resolveMarketplaceCreds('jiomart')
    return actions.runOrderAction(registry.getAdapter('jiomart', creds!), t, { action })
  }
  const pushed = () => {
    const rows = fake.path('/ims/v3/inventory').flatMap(c => c.body as { sku: string; quantity: number }[]).filter(r => r.sku === sku)
    return rows.at(-1)?.quantity
  }
  // An order event sends the stock in the background; it can hold the channel's lock while the sync around it ends.
  const soon = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 100 })
  const pushedIs = (quantity: number) => soon(() => expect(pushed()).toBe(quantity))
  const order = (id: string, quantity: number) =>
    fake.add({
      id,
      orderDate: new Date(Date.now() - 3_600_000).toISOString(),
      orderPrice: { currency: 'INR', orderTotalAmount: 333.33 * quantity, codAmount: 0 },
      orderItems: [{ orderItemId: `${id}-1`, sku, quantity, orderItemPrice: { totalMarkedPrice: 400 * quantity, discount: 66.67 * quantity, transferPrice: 280 * quantity, totalItemPrice: 333.33 * quantity } }],
    })

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    sync = await import('@/lib/marketplace/sync')
    actions = await import('@/lib/marketplace/order-actions')
    registry = await import('@/lib/marketplace/registry')
    resolve = await import('@/lib/integrations/resolve')
    productId = (await db.queryOne<{ id: string }>(`INSERT INTO products (sku, name, slug, base_price, inventory_quantity) VALUES ($1, $1, $1, 333.33, 10) RETURNING id`, [sku]))!.id
    await db.query(`INSERT INTO marketplace_listings (channel, product_id, our_sku, marketplace_sku, status) VALUES ('jiomart', $1, $2, $2, 'live')`, [productId, sku])
    await resolve.saveMarketplaceCreds('jiomart', {
      mode: 'sandbox',
      fields: { connect_via: 'konnect', konnect_username: 'store-user', konnect_password: 'store-pass', warehouse_ids: 'LOC-1' },
      push_token: `push-${tag}`,
    } as any)
    fake = fakeKonnect()
    fake.listings.push({ sku, is_active: true, channel_sku: `ART-${tag}`, channel: 'JIOMART' })
  })

  afterAll(async () => {
    await db.query(`DELETE FROM marketplace_settlement_lines WHERE channel = 'jiomart'`).catch(() => {})
    await endPool()
  })

  it('shows the product listed and active on JioMart', async () => {
    const { listingStatesGet } = await import('@/lib/marketplace/files-route')
    const body = await (await listingStatesGet('jiomart')).json()
    expect(body.listings.filter((l: { productId: string }) => l.productId === productId)).toEqual([expect.objectContaining({ sku, state: 'active' })])
  })

  it('brings the order in by polling and holds its pieces back from JioMart', async () => {
    order(first, 3)
    await sync.runMarketplaceSync('jiomart')
    const m = await market(first)
    expect(m).toMatchObject({ status: 'created', stock_state: 'none' })
    expect(m!.order_id).toBeTruthy()
    await pushedIs(7)
  })

  it('takes the stock on accept, packs under our invoice number and gives the label', async () => {
    expect((await act(first, 'accept')).status).toBe('accepted')
    expect(fake.orders.get(first)!.orderStatus).toBe('CONFIRMED')
    expect(await stock()).toBe(7)
    expect((await market(first))!.stock_state).toBe('deducted')
    expect((await act(first, 'pack')).status).toBe('packed')
    const inv = await db.queryOne<{ invoice_number: string | null }>(`SELECT invoice_number FROM orders WHERE id = $1`, [(await market(first))!.order_id])
    expect(inv!.invoice_number).toBeTruthy()
    expect(fake.orders.get(first)).toMatchObject({ orderStatus: 'COMPLETED', invoiceNumber: inv!.invoice_number })
    const creds = await resolve.resolveMarketplaceCreds('jiomart')
    const label = await registry.getAdapter('jiomart', creds!).document!('label', first)
    expect(label.body.toString()).toBe('%PDF-label')
    expect((await act(first, 'ready_to_dispatch')).status).toBe('ready_to_dispatch')
    await sync.runMarketplaceSync('jiomart')
    expect((await market(first))!.status).toBe('shipped')
  })

  it('gives the pieces back to JioMart when the customer cancels', async () => {
    order(second, 2)
    await sync.runMarketplaceSync('jiomart')
    await pushedIs(5)
    later(second, 'CANCELLED')
    await sync.runMarketplaceSync('jiomart')
    expect((await market(second))!.status).toBe('cancelled')
    expect(await stock()).toBe(7)
    await pushedIs(7)
  })

  it('takes the return back piece by piece, one piece bad', async () => {
    later(first, 'RETURN_DELIVERED')
    await sync.runMarketplaceSync('jiomart')
    const ret = await db.queryOne<{ id: string; status: string }>(`SELECT id, status FROM marketplace_returns WHERE channel = 'jiomart' AND marketplace_order_id = $1`, [(await market(first))!.id])
    expect(ret).toBeTruthy()
    const { returnsActionPost } = await import('@/lib/marketplace/orders-route')
    const req = new NextRequest('https://acme.jeffistores.in/api/admin/marketplaces/jiomart/returns/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: ret!.id, action: 'qc_fail', pieces: [{ lineId: `${first}-1`, good: 2, bad: 1, remarks: 'Cracked case' }] }),
    })
    const res = await returnsActionPost(req, 'jiomart', admin)
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
    const sent = fake.path('/oms/v3/shipment/return').at(-1)!.body[0]
    expect(sent.orderItems).toEqual([
      { orderItemId: `${first}-1`, quantity: 2, badQc: false },
      expect.objectContaining({ orderItemId: `${first}-1`, quantity: 1, badQc: true, remarks: 'Cracked case' }),
    ])
    expect((await db.queryOne<{ status: string }>(`SELECT status FROM marketplace_returns WHERE id = $1`, [ret!.id]))!.status).toBe('qc_failed')
    // The two good pieces are back in stock in the same step; the bad one is not.
    expect(await stock()).toBe(9)
  })

  it('reads the payout file, to the paisa', async () => {
    const { settlementsImport } = await import('@/lib/marketplace/catalog-routes')
    const csv = [
      'Disbursement ID,Disbursement Date,Order ID,Order Item ID,Sale Amount,Commission (Rs.),Total TCS Deducted,Disbursement Amount',
      `UTR-${tag},2026-12-24,${first},${first}-1,999.99,120.01,9.99,869.99`,
      `UTR-${tag},2026-12-24,${second},${second}-1,666.66,80.00,6.67,579.99`,
    ].join('\n')
    const form = new FormData()
    form.set('file', new File([csv], 'disbursement.csv', { type: 'text/csv' }))
    form.set('commit', '1')
    const res = await settlementsImport(new NextRequest('https://acme.jeffistores.in/api/admin/marketplaces/jiomart/settlements/import', { method: 'POST', body: form }), 'jiomart', admin)
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
    const sum = await db.queryOne<{ net: string; tax: string; n: number }>(
      `SELECT sum(l.net_amount)::text AS net, sum(l.tax_withheld)::text AS tax, count(*)::int AS n
         FROM marketplace_settlement_lines l JOIN marketplace_settlements s ON s.id = l.settlement_id WHERE l.channel = 'jiomart' AND s.settlement_ref = $1`,
      [`UTR-${tag}`]
    )
    expect(sum).toEqual({ net: '1449.98', tax: '16.66', n: 2 })
  })

  const HEAD = 'Order ID,Order Item ID,Seller SKU,Order Status,Item Quantity,Final Invoice Amount,Buyer Invoice ID,Buyer Invoice Date'
  const readReport = async (rows: string[]) => {
    const { channelFilePost } = await import('@/lib/marketplace/files-route')
    const form = new FormData()
    form.set('file', new File([[HEAD, ...rows].join('\n')], 'report.csv', { type: 'text/csv' }))
    form.set('commit', '1')
    const req = new NextRequest('https://acme.jeffistores.in/api/admin/marketplaces/jiomart/files/order_report', { method: 'POST', body: form })
    const res = await channelFilePost(req, 'jiomart', 'order_report', admin)
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200)
  }
  const check = async (id: string, body: object) => {
    const { returnsActionPost } = await import('@/lib/marketplace/orders-route')
    const req = new NextRequest('https://acme.jeffistores.in/api/admin/marketplaces/jiomart/returns/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...body }) })
    return returnsActionPost(req, 'jiomart', admin)
  }
  const returnsOf = (marketplaceOrderId: string) =>
    db.queryMany<{ id: string; external_return_id: string; return_type: string; status: string; pieces: Record<string, number> | null }>(
      `SELECT id, external_return_id, return_type, status, raw->'pieces' AS pieces FROM marketplace_returns WHERE marketplace_order_id = $1 ORDER BY created_at`,
      [marketplaceOrderId]
    )
  const total = async (id: string) => Number((await db.queryOne<{ t: string }>(`SELECT o.total_amount AS t FROM orders o JOIN marketplace_orders m ON m.order_id = o.id WHERE m.channel = 'jiomart' AND m.external_order_id = $1`, [id]))!.t)

  it('reads the report: item states make the order state, a return row is a return, a later report corrects by the difference', async () => {
    const r = `R-${tag}`
    const report = [
      `${r},${r}-1,${sku},Shipped,2,666.66,INV-${tag},2026-12-24`,
      `${r},${r}-2,${sku},Cancelled,1,333.33,INV-${tag},2026-12-24`,
      `${r},${r}-1,${sku},Returned,-1,-333.33,CN-${tag},2026-12-25`,
    ]
    await readReport(report)
    const m = (await market(r))!
    // Shipped as long as one item is; cancelled only when all are; the return doesn't make it "returned".
    expect(m.status).toBe('shipped')
    // A part return leaves the total as sold; the cancelled item is not in it.
    expect(await total(r)).toBe(666.66)
    expect(await stock()).toBe(7)
    const [ret] = await returnsOf(m.id)
    expect(ret).toMatchObject({ external_return_id: `${r}-R-CN-${tag}`, status: 'received', pieces: { [`${r}-1`]: 1 } })
    // The same report again changes nothing.
    await readReport(report)
    expect(await stock()).toBe(7)
    expect(await returnsOf(m.id)).toHaveLength(1)
    // A later report says three were sold: one more piece leaves, once.
    const corrected = [`${r},${r}-1,${sku},Shipped,3,999.99,INV-${tag},2026-12-24`, `${r},${r}-2,${sku},Cancelled,1,333.33,INV-${tag},2026-12-24`]
    await readReport(corrected)
    await readReport(corrected)
    expect(await total(r)).toBe(999.99)
    expect(await stock()).toBe(6)
    // Only the piece of the return row can come back, and the check takes numbers, not a yes.
    expect((await check(ret.id, { action: 'qc_pass' })).status).not.toBe(200)
    expect((await check(ret.id, { action: 'qc_pass', pieces: [{ lineId: `${r}-1`, good: 2, bad: 0 }] })).status).not.toBe(200)
    expect((await check(ret.id, { action: 'qc_pass', pieces: [{ lineId: `${r}-1`, good: 1, bad: 0 }] })).status).toBe(200)
    expect(await stock()).toBe(7)
    expect(await total(r)).toBe(999.99)
  })

  it('finds an order under either number and keeps both', async () => {
    const k = `K3-${tag}`
    await readReport([`JM-${k},JM-${k}-1,${sku},Delivered,1,333.33,INV3-${tag},2026-12-24`])
    expect(await stock()).toBe(6)
    fake.add({ id: k, orderStatus: 'DELIVERED', orderDate: new Date(Date.now() - 3_600_000).toISOString(), orderItems: [{ orderItemId: `JM-${k}-1`, sku, quantity: 1, orderItemPrice: { totalMarkedPrice: 400, discount: 66.67, transferPrice: 280, totalItemPrice: 333.33 } }] })
    await sync.runMarketplaceSync('jiomart')
    const rows = await db.queryMany<{ external_order_id: string; alt_order_id: string | null }>(
      `SELECT external_order_id, alt_order_id FROM marketplace_orders WHERE channel = 'jiomart' AND (external_order_id = ANY($1) OR alt_order_id = ANY($1))`,
      [[k, `JM-${k}`]]
    )
    expect(rows).toEqual([{ external_order_id: k, alt_order_id: `JM-${k}` }])
    expect(await stock()).toBe(6)
  })

  it('leaves out orders placed before the way of connecting changed, and counts them', async () => {
    const creds = (await resolve.resolveMarketplaceCreds('jiomart'))!
    await resolve.saveMarketplaceCreds('jiomart', { ...creds, fields: { ...creds.fields, connect_via_since: new Date().toISOString() } } as any)
    const k = `K4-${tag}`
    order(k, 1)
    await sync.runMarketplaceSync('jiomart')
    expect(await market(k)).toBeNull()
    const { channelFilesGet } = await import('@/lib/marketplace/files-route')
    expect((await (await channelFilesGet('jiomart')).json()).leftOut).toBeGreaterThanOrEqual(1)
    await resolve.saveMarketplaceCreds('jiomart', creds as any)
  })

  it('checks an undelivered parcel in here, without Konnect, and its good pieces come back', async () => {
    const k = `K5-${tag}`
    fake.add({ id: k, orderStatus: 'TRANSIT', orderDate: new Date(Date.now() - 3_600_000).toISOString(), orderItems: [{ orderItemId: `${k}-1`, sku, quantity: 1, orderItemPrice: { totalMarkedPrice: 400, discount: 66.67, transferPrice: 280, totalItemPrice: 333.33 } }] })
    await sync.runMarketplaceSync('jiomart')
    expect(await stock()).toBe(5)
    later(k, 'RTO_DELIVERED')
    await sync.runMarketplaceSync('jiomart')
    const [ret] = await returnsOf((await market(k))!.id)
    expect(ret).toMatchObject({ return_type: 'rto', status: 'received' })
    const calls = fake.path('/oms/v3/shipment/return').length
    expect((await check(ret.id, { action: 'qc_pass', pieces: [{ lineId: `${k}-1`, good: 1, bad: 0 }] })).status).toBe(200)
    expect(fake.path('/oms/v3/shipment/return')).toHaveLength(calls)
    expect(await stock()).toBe(6)
  })

  it('a return first heard of when closed still waits for our check; a second return gets its own row', async () => {
    const k = `K6-${tag}`
    fake.add({ id: k, orderStatus: 'DELIVERED', orderDate: new Date(Date.now() - 3_600_000).toISOString(), orderItems: [{ orderItemId: `${k}-1`, sku, quantity: 2, orderItemPrice: { totalMarkedPrice: 800, discount: 133.34, transferPrice: 560, totalItemPrice: 666.66 } }] })
    await sync.runMarketplaceSync('jiomart')
    later(k, 'CREDIT_NOTE_GENERATED')
    await sync.runMarketplaceSync('jiomart')
    const id = (await market(k))!.id
    expect((await returnsOf(id))[0].status).toBe('received')
    await readReport([`JM-${k},${k}-1,${sku},Returned,-1,-333.33,CN6-${tag},2026-12-26`])
    expect(await returnsOf(id)).toHaveLength(2)
  })

  it('a product taken off JioMart gets stock 0 and no price; chosen again, both go out', async () => {
    const { pushMarketplacePrices } = await import('@/lib/marketplace/prices')
    const prices = () => fake.path('/ims/v3/price').flatMap(c => c.body as { sku: string; esp: number }[]).filter(r => r.sku === sku)
    await db.query(`UPDATE products SET base_price = 349, mrp = 400 WHERE id = $1`, [productId])
    await db.query(`INSERT INTO channel_products (channel, product_id, listed) VALUES ('jiomart', $1, false)`, [productId])
    await sync.runMarketplaceSync('jiomart')
    await pushedIs(0)
    const before = prices().length
    await pushMarketplacePrices('jiomart')
    expect(prices()).toHaveLength(before)
    await db.query(`DELETE FROM channel_products WHERE channel = 'jiomart' AND product_id = $1`, [productId])
    await sync.runMarketplaceSync('jiomart')
    await soon(() => expect(pushed()).toBeGreaterThan(0))
    await pushMarketplacePrices('jiomart')
    expect(prices().at(-1)?.esp).toBe(349)
  })

  it('the finance overview counts JioMart, and a payout in another currency by its value in ours', async () => {
    const { loadMarketplaceSettlementsOverview } = await import('@/lib/marketplace/settlements')
    const ins = `INSERT INTO marketplace_settlements (channel, settlement_ref, settled_on, gross, commission, fees, tax_withheld, refunds, adjustments, net_amount, currency, source, breakdown)
                 VALUES ('jiomart', $1, '2025-01-10', $2, 0, $3, 0, 0, 0, $4, $5, 'upload', $6::jsonb)`
    await db.query(ins, [`P1-${tag}`, 1000, 100, 900, 'INR', '{}'])
    await db.query(ins, [`P2-${tag}`, 10, 1, 9, 'USD', '{"store_net": 765}'])
    await db.query(ins, [`P3-${tag}`, 10, 1, 9, 'USD', '{}'])
    const d = await loadMarketplaceSettlementsOverview({ from: '2025-01-09', to: '2025-01-11' })
    const jm = d.channels.find(c => c.channel === 'jiomart')!
    expect(jm).toMatchObject({ label: 'JioMart (Reliance)', count: 2, net: 1665, gross: 1850, charges: 185, unconverted: 1 })
    expect(d.recent.filter(r => r.channel === 'jiomart').map(r => r.net).sort()).toEqual([765, 900])
    await db.query(`DELETE FROM marketplace_settlements WHERE settlement_ref = ANY($1::text[])`, [[`P1-${tag}`, `P2-${tag}`, `P3-${tag}`]])
  })
})
