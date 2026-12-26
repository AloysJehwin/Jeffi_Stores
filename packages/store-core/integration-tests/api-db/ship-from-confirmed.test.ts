// @vitest-environment node
//
// DB-backed (jeffi_test): an order sent with the store's own carrier straight from confirmed leaves the stock and gets
// its invoice number first, as on the move to processing. What can't leave stays confirmed, without a tracking number.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const flags = vi.hoisted(() => ({ inventoryValidationEnabled: true }))
vi.mock('@/lib/catalog/site-controls', async orig => {
  const real = await orig<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), ...flags }) }
})
const invoice = vi.hoisted(() => ({ assignInvoiceNumber: vi.fn(async () => null) }))
vi.mock('@/lib/documents/invoice', () => invoice)
vi.mock('@/lib/email', () => ({ sendOrderStatusUpdate: vi.fn(async () => {}) }))

describe.skipIf(!API_DB_ENABLED)('own carrier from confirmed (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let tracking: typeof import('@/lib/shipping/manual-tracking')
  const tag = uniqueSuffix()
  const productIds: string[] = []
  const orderIds: string[] = []

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id
  const product = async (stock: number, serialized = false) => {
    const id = await insert(`INSERT INTO products (sku, name, slug, base_price, inventory_quantity, serialized) VALUES ($1, $1, $1, 10, $2, $3)`, [`own-${tag}-${productIds.length}`, stock, serialized])
    productIds.push(id)
    return id
  }
  // Two boxes of twelve.
  const order = async (productId: string, status = 'confirmed') => {
    const id = await insert(`INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount) VALUES ($1, $2, 'paid', 240, 240)`, [`${tag}-${orderIds.length}`, status])
    orderIds.push(id)
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, sold_unit, sold_unit_factor, base_quantity)
       VALUES ($1, $2, 'Bolt', 2, 120, 240, 'box', 12, 24)`,
      [id, productId]
    )
    return id
  }
  const ship = (id: string) => tracking.setManualTracking(id, { carrier: 'Test Kurier', trackingNumber: `TK${tag}` })
  const now = async (orderId: string, productId: string) => ({
    ...(await db.queryOne<any>(`SELECT status, awb_number FROM orders WHERE id = $1`, [orderId])),
    stock: Number((await db.queryOne<any>(`SELECT inventory_quantity AS n FROM products WHERE id = $1`, [productId]))!.n),
    sales: Number((await db.queryOne<any>(`SELECT count(*) AS n FROM inventory_transactions WHERE reference_type = 'order' AND reference_id = $1 AND transaction_type = 'sale'`, [orderId]))!.n),
  })

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    tracking = await import('@/lib/shipping/manual-tracking')
  })
  beforeEach(() => {
    flags.inventoryValidationEnabled = true
    invoice.assignInvoiceNumber.mockClear()
  })
  afterAll(async () => {
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds])
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds])
    await endPool()
  })

  it('takes the pieces out of stock once, numbers the invoice and ships', async () => {
    const p = await product(30)
    const id = await order(p)
    expect(await ship(id)).toEqual({ ok: true, created: true })
    expect(await now(id, p)).toEqual({ status: 'shipped', awb_number: `TK${tag}`, stock: 6, sales: 1 })
    expect(invoice.assignInvoiceNumber).toHaveBeenCalledExactlyOnceWith(null, id)
    // A corrected number is the same parcel.
    expect(await ship(id)).toEqual({ ok: true, created: false })
    expect(await now(id, p)).toMatchObject({ stock: 6, sales: 1 })
  })

  it('refuses what is not there, names it, and leaves the order as it was', async () => {
    const p = await product(23)
    const id = await order(p)
    expect(await ship(id)).toEqual({ ok: false, status: 409, key: 'startProcessing.stock', values: { items: 'Bolt (23/24)' } })
    expect(await now(id, p)).toEqual({ status: 'confirmed', awb_number: null, stock: 23, sales: 0 })
    expect(invoice.assignInvoiceNumber).not.toHaveBeenCalled()
  })

  it('leaves the choice of a serial number to the packer', async () => {
    const p = await product(30, true)
    const id = await order(p)
    expect(await ship(id)).toEqual({ ok: false, status: 409, key: 'startProcessing.serials' })
    expect(await now(id, p)).toEqual({ status: 'confirmed', awb_number: null, stock: 30, sales: 0 })
  })

  it('waits for the answer to a change of address', async () => {
    const p = await product(30)
    const id = await order(p)
    await db.query(`INSERT INTO address_change_requests (order_id, status, new_address_snapshot) VALUES ($1, 'pending', '{}')`, [id])
    expect(await ship(id)).toEqual({ ok: false, status: 409, key: 'startProcessing.address' })
    expect(await now(id, p)).toMatchObject({ status: 'confirmed', stock: 30 })
  })

  it('counts nothing where the store keeps no stock, and nothing again for an order in processing', async () => {
    const p = await product(5)
    flags.inventoryValidationEnabled = false
    const id = await order(p)
    expect(await ship(id)).toEqual({ ok: true, created: true })
    expect(await now(id, p)).toMatchObject({ status: 'shipped', stock: 5, sales: 0 })
    flags.inventoryValidationEnabled = true
    const packed = await order(p, 'processing')
    expect(await ship(packed)).toEqual({ ok: true, created: true })
    expect(await now(packed, p)).toMatchObject({ status: 'shipped', stock: 5, sales: 0 })
  })
})
