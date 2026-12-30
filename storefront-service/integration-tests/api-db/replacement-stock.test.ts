// @vitest-environment node
//
// DB-backed (jeffi_test): a replacement order takes its stock when it is created, like any other order, and moving it
// to processing doesn't ask for that stock again. It goes to the address the first order was placed with.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const flags = vi.hoisted(() => ({ inventoryValidationEnabled: true }))
vi.mock('@/lib/catalog/site-controls', async orig => {
  const real = await orig<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), ...flags }) }
})
// document-service numbers and draws the invoice.
vi.mock('@/lib/documents/invoice', () => ({ assignInvoiceNumber: async () => null, generateOrderInvoice: async () => null }))

describe.skipIf(!API_DB_ENABLED)('stock of a replacement order (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let review: typeof import('@storefront/app/api/(public)/orders/[id]/return-review/route')
  let order: typeof import('@storefront/app/api/(public)/orders/[id]/route')
  let sid = ''
  let warehouseId = ''
  let binId = ''
  const tag = uniqueSuffix()
  const productIds: string[] = []
  const orderIds: string[] = []

  const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id
  const product = async (stock: number, tracked: 'perishable' | 'serialized' | null = null) => {
    const id = await insert(
      `INSERT INTO products (sku, name, slug, base_price, inventory_quantity, perishable, serialized) VALUES ($1, $1, $1, 10, $2, $3, $4)`,
      [`rpl-${tag}-${productIds.length}`, stock, tracked === 'perishable', tracked === 'serialized']
    )
    productIds.push(id)
    return id
  }
  const batch = (productId: string, pieces: number, expiry: string) =>
    insert(`INSERT INTO product_batches (product_id, location_id, quantity_remaining, expiry_date) VALUES ($1, $2, $3, $4)`, [productId, binId, pieces, expiry])
  // An order of 2 boxes of 12. One box is back at the store, for a replacement.
  const returned = async (productId: string) => {
    const orderId = await insert(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount) VALUES ($1, 'return_received', 'paid', 240, 240)`,
      [`${tag}-${orderIds.length}`]
    )
    orderIds.push(orderId)
    const itemId = await insert(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, sold_unit, sold_unit_factor, base_quantity)
       VALUES ($1, $2, 'Bolt', 2, 120, 240, 'box', 12, 24)`,
      [orderId, productId]
    )
    const requestId = await insert(`INSERT INTO return_requests (order_id, type, status, reason) VALUES ($1, 'replacement', 'received', 'damaged')`, [orderId])
    await db.query(
      `INSERT INTO return_request_items (return_request_id, order_item_id, product_id, product_name, quantity, unit_price, refund_amount)
       VALUES ($1, $2, $3, 'Bolt', 1, 120, 120)`,
      [requestId, itemId, productId]
    )
    return orderId
  }
  const replace = async (orderId: string) => {
    const req = await apiRequest('POST', `http://localhost/api/orders/${orderId}/return-review`, { sid, body: { action: 'process', restock: false } })
    const res = await review.POST(req, ctx(orderId))
    const body = await res.json()
    if (body.replacementOrderId) orderIds.push(body.replacementOrderId)
    return { status: res.status, code: body.code, id: body.replacementOrderId as string }
  }
  const stock = async (productId: string) =>
    Number((await db.queryOne<{ q: string }>(`SELECT inventory_quantity AS q FROM products WHERE id = $1`, [productId]))!.q)
  const shelved = async (productId: string) =>
    Number((await db.queryOne<{ q: string }>(`SELECT COALESCE(SUM(quantity), 0) AS q FROM shelf_stock WHERE product_id = $1`, [productId]))!.q)
  const status = async (orderId: string) => (await db.queryOne<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [orderId]))!.status

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    review = await import('@storefront/app/api/(public)/orders/[id]/return-review/route')
    order = await import('@storefront/app/api/(public)/orders/[id]/route')
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['orders:write'], 'manager'))
    warehouseId = await insert(`INSERT INTO warehouses (name, code) VALUES ($1, $1)`, [`R${tag}`])
    binId = await insert(
      `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code) VALUES ($1, 'A', '01', 'A', '1', $2)`,
      [warehouseId, `R${tag}-A`]
    )
  })
  beforeEach(() => {
    flags.inventoryValidationEnabled = true
  })
  afterAll(async () => {
    const remove = (table: string, column: string, ids: string[]) =>
      db.query(`DELETE FROM ${table} WHERE ${column} = ANY($1::uuid[])`, [ids]).catch(() => {})
    await remove('return_requests', 'order_id', orderIds)
    await remove('orders', 'id', orderIds)
    for (const table of ['shelf_stock_transactions', 'shelf_stock', 'product_serials', 'product_batches']) await remove(table, 'product_id', productIds)
    await remove('products', 'id', productIds)
    await remove('warehouses', 'id', [warehouseId])
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('takes the 12 pieces of a box, off the shelf too, and processing needs no more', async () => {
    const p = await product(12)
    await db.query(`INSERT INTO shelf_stock (location_id, product_id, quantity) VALUES ($1, $2, 12)`, [binId, p])
    const r = await replace(await returned(p))
    expect(r.status).toBe(200)
    expect([await stock(p), await shelved(p)]).toEqual([0, 0])
    const line = await db.queryOne(`SELECT quantity::float8, sold_unit, base_quantity::float8 FROM order_items WHERE order_id = $1`, [r.id])
    expect(line).toEqual({ quantity: 1, sold_unit: 'box', base_quantity: 12 })

    const res = await order.PATCH(await apiRequest('PATCH', `http://localhost/api/orders/${r.id}`, { sid, body: { status: 'processing' } }), ctx(r.id))
    expect(res.status).toBe(200)
    expect([await status(r.id), await stock(p)]).toEqual(['processing', 0])
  })

  it('takes batches, the first to expire first', async () => {
    const p = await product(25, 'perishable')
    const later = await batch(p, 20, '2099-06-01')
    await batch(p, 5, '2099-01-01')
    expect((await replace(await returned(p))).status).toBe(200)
    const batches = await db.queryMany(`SELECT id, quantity_remaining::float8 AS pieces FROM product_batches WHERE product_id = $1`, [p])
    expect(batches).toEqual([{ id: later, pieces: 13 }])
    expect(await stock(p)).toBe(13)
  })

  it('takes serial numbers', async () => {
    const p = await product(13, 'serialized')
    const b = await batch(p, 13, '2099-01-01')
    await db.query(`INSERT INTO product_serials (product_id, batch_id, serial_number) SELECT $1, $2, $3::text || n FROM generate_series(1, 13) n`, [p, b, tag])
    const r = await replace(await returned(p))
    expect(r.status).toBe(200)
    const sold = await db.queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM product_serials WHERE product_id = $1 AND status = 'sold' AND order_id = $2`, [p, r.id])
    expect(sold!.n).toBe(12)
    expect(await stock(p)).toBe(1)
  })

  it('is refused when the stock is short, and the return stays open', async () => {
    const p = await product(11)
    const o = await returned(p)
    expect(await replace(o)).toEqual({ status: 409, code: 'OUT_OF_STOCK', id: undefined })
    expect([await stock(p), await status(o)]).toEqual([11, 'return_received'])
    expect(await db.queryMany(`SELECT id FROM orders WHERE original_order_id = $1`, [o])).toEqual([])
  })

  it('takes nothing with stock checks off', async () => {
    flags.inventoryValidationEnabled = false
    const p = await product(5)
    const r = await replace(await returned(p))
    expect(r.status).toBe(200)
    expect(await stock(p)).toBe(5)
    expect(await db.queryMany(`SELECT id FROM inventory_transactions WHERE reference_id = $1`, [r.id])).toEqual([])
  })

  it('carries the address of the order it replaces', async () => {
    flags.inventoryValidationEnabled = false
    const o = await returned(await product(5))
    const copy = { full_name: 'Asha Rao', city: 'Kochi', postal_code: '682001' }
    await db.query(`UPDATE orders SET shipping_address_snapshot = $2, billing_address_snapshot = $2 WHERE id = $1`, [o, copy])
    const r = await replace(o)
    const kept = await db.queryOne(`SELECT shipping_address_snapshot AS shipping, billing_address_snapshot AS billing FROM orders WHERE id = $1`, [r.id])
    expect(kept).toEqual({ shipping: copy, billing: copy })
  })
})
