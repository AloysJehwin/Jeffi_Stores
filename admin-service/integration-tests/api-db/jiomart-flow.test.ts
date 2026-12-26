// @vitest-environment node
//
// DB-backed: JioMart through a fake Fynd Konnect, from the listing to the payout. Listed → an order in, JioMart's stock
// down → accepted, our stock down → packed under our invoice number, label → a second order cancelled by the customer,
// JioMart's stock back → the first returned, one piece bad → the payout file read, to the paisa.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'
import { fakeKonnect } from '../../../packages/store-core/tests/lib/marketplace/jiomart/fake-konnect'

process.env.SOCIAL_TOKEN_ENC_KEY ??= '7'.repeat(64)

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
    expect(body.listings).toEqual([expect.objectContaining({ productId, sku, state: 'active' })])
  })

  it('brings the order in by polling and holds its pieces back from JioMart', async () => {
    order(first, 3)
    await sync.runMarketplaceSync('jiomart')
    const m = await market(first)
    expect(m).toMatchObject({ status: 'created', stock_state: 'none' })
    expect(m!.order_id).toBeTruthy()
    expect(pushed()).toBe(7)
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
    expect(pushed()).toBe(5)
    later(second, 'CANCELLED')
    await sync.runMarketplaceSync('jiomart')
    expect((await market(second))!.status).toBe('cancelled')
    expect(await stock()).toBe(7)
    expect(pushed()).toBe(7)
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
})
