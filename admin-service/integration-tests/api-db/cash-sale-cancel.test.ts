// @vitest-environment node
//
// DB-backed (jeffi_test): cancelling a cash sale puts back the pieces its own stock movements say it took.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

type Line = { product_id: string; quantity: number; buy_unit?: string }

describe.skipIf(!API_DB_ENABLED)('cash sale cancel (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let deduct: typeof import('@/lib/orders/inventory-deduct')
  let route: typeof import('@admin/app/api/(admin)/admin/cash-sale/[id]/detail/route')
  let sid = ''
  let warehouseId = ''
  let binId = ''
  const tag = uniqueSuffix()
  const productIds: string[] = []
  const saleIds: string[] = []

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id
  // 100 pieces in one bin, sold by the piece or in boxes of 12.
  const product = async (perishable = false) => {
    const id = await insert(
      `INSERT INTO products (sku, name, slug, base_price, inventory_quantity, perishable) VALUES ($1, $1, $1, 10, 100, $2)`,
      [`cancel-${tag}-${productIds.length}`, perishable]
    )
    productIds.push(id)
    await db.query(`INSERT INTO product_units (product_id, unit, factor) VALUES ($1, 'box', 12)`, [id])
    await db.query(`INSERT INTO shelf_stock (location_id, product_id, quantity) VALUES ($1, $2, 100)`, [binId, id])
    if (perishable) await db.query(`INSERT INTO product_batches (product_id, location_id, quantity_remaining) VALUES ($1, $2, 100)`, [id, binId])
    return id
  }
  // A sale as the cash-sale screen records it. With stock checks off it takes nothing.
  const sell = async (lines: Line[], stockChecks = true) => {
    const id = await insert(`INSERT INTO cash_sales (sale_number, subtotal, total_amount) VALUES ($1, 10, 10)`, [`CANCEL-${tag}-${saleIds.length}`])
    saleIds.push(id)
    for (const l of lines)
      await db.query(
        `INSERT INTO cash_sale_items (sale_id, product_id, product_name, quantity, unit_price, total_price, buy_unit) VALUES ($1, $2, 'Cancel', $3, 10, 10, $4)`,
        [id, l.product_id, l.quantity, l.buy_unit ?? null]
      )
    if (stockChecks)
      await db.withTransaction(client => deduct.deductStockForLines(client, id, lines.map(l => ({ id: crypto.randomUUID(), ...l }))))
    return id
  }
  const cancel = async (id: string) => {
    const req = await apiRequest('PATCH', `http://localhost/api/admin/cash-sale/${id}/detail`, { sid, body: { action: 'cancel' } })
    return (await route.PATCH(req, { params: Promise.resolve({ id }) })).status
  }
  const left = async (productId: string) => {
    const r = await db.queryOne<{ stock: string; shelved: string }>(
      `SELECT inventory_quantity AS stock, (SELECT SUM(quantity) FROM shelf_stock WHERE product_id = p.id) AS shelved FROM products p WHERE id = $1`,
      [productId]
    )
    return { stock: Number(r!.stock), shelved: Number(r!.shelved) }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    deduct = await import('@/lib/orders/inventory-deduct')
    route = await import('@admin/app/api/(admin)/admin/cash-sale/[id]/detail/route')
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['invoices:read', 'invoices:write'], 'manager'))
    warehouseId = await insert(`INSERT INTO warehouses (name, code) VALUES ($1, $1)`, [`C${tag}`])
    binId = await insert(
      `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code) VALUES ($1, 'A', '01', 'A', '1', $2)`,
      [warehouseId, `C${tag}-A`]
    )
  })

  afterAll(async () => {
    const remove = (table: string, column: string, ids: string[]) =>
      db.query(`DELETE FROM ${table} WHERE ${column} = ANY($1::uuid[])`, [ids]).catch(() => {})
    await remove('cash_sales', 'id', saleIds)
    for (const table of ['shelf_stock_transactions', 'shelf_stock', 'product_batches']) await remove(table, 'product_id', productIds)
    await remove('products', 'id', productIds)
    await remove('warehouses', 'id', [warehouseId])
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('puts back the pieces of 2 boxes, in stock and in their bin', async () => {
    const p = await product()
    const sale = await sell([{ product_id: p, quantity: 2, buy_unit: 'box' }])
    expect(await left(p)).toEqual({ stock: 76, shelved: 76 })
    expect(await cancel(sale)).toBe(200)
    expect(await left(p)).toEqual({ stock: 100, shelved: 100 })
  })

  it('puts nothing back for a sale that took nothing', async () => {
    const p = await product()
    const sale = await sell([{ product_id: p, quantity: 2, buy_unit: 'box' }], false)
    expect(await cancel(sale)).toBe(200)
    expect(await left(p)).toEqual({ stock: 100, shelved: 100 })
  })

  it('puts a batch back once when two lines were sold from it', async () => {
    const p = await product(true)
    const sale = await sell([{ product_id: p, quantity: 1, buy_unit: 'box' }, { product_id: p, quantity: 3 }])
    expect(await left(p)).toEqual({ stock: 85, shelved: 85 })
    expect(await cancel(sale)).toBe(200)
    expect(await left(p)).toEqual({ stock: 100, shelved: 100 })
  })
})
