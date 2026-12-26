// @vitest-environment node
//
// DB-backed (jeffi_test): an order takes a plain product off its bins one at a time, in packing's order, and a cancel
// puts it back into one. Shelving, taking and moving units leave the stock alone. Batches count with a shelf or without.
// Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// adjustStock and moveStock open a transaction of their own: here it is a savepoint in the case's.
const nested = vi.hoisted(() => ({ client: null as PoolClient | null }))
const SAVEPOINT: Record<string, string> = { BEGIN: 'SAVEPOINT own', COMMIT: 'RELEASE own', ROLLBACK: 'ROLLBACK TO own' }
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  return { ...real, getClient: async () => nested.client ?? real.getClient() }
})

describe.skipIf(!API_DB_ENABLED)('shelf bins and batches (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let deduct: typeof import('@/lib/orders/inventory-deduct')
  let restore: typeof import('@/lib/orders/order-stock')
  let shelf: typeof import('@/lib/catalog/shelf')
  let c: PoolClient
  let main = ''
  let north = ''
  const tag = uniqueSuffix()

  const id = async (sql: string, params: unknown[]) => (await c.query<{ id: string }>(`${sql} RETURNING id`, params)).rows[0].id
  const location = (warehouseId: string, codes: [string, string, string, string | null], display: string) =>
    id(
      `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code) VALUES ($1, $2, $3, $4, $5, $6)`,
      [warehouseId, ...codes, display]
    )
  const warehouse = async (code: string, isDefault: boolean) => {
    const w = await id(`INSERT INTO warehouses (name, code, is_default) VALUES ($1, $1, $2)`, [`${code}${tag}`, isDefault])
    await location(w, ['OPEN', 'SHELF', '01', null], `${code}-OPEN`)
    return w
  }
  // A product and what each of its bins holds, shelved yesterday.
  const product = async (stock: number, bins: [warehouseId: string, code: string, quantity: number][]) => {
    const p = await id(`INSERT INTO products (sku, name, slug, base_price, inventory_quantity) VALUES ($1, $1, $1, 100, $2)`, [
      `bins-${tag}-${stock}`,
      stock,
    ])
    for (const [w, code, quantity] of bins)
      await c.query(
        `INSERT INTO shelf_stock (location_id, product_id, quantity, updated_at) VALUES ($1, $2, $3, now() - interval '1 day')`,
        [await location(w, ['A', '01', 'A', code], code), p, quantity]
      )
    return p
  }
  const order = async (warehouseId: string | null, productId: string, quantities: number[]) => {
    const o = await id(`INSERT INTO orders (order_number, subtotal, total_amount, warehouse_id) VALUES ($1, 100, 100, $2)`, [
      `BINS-${tag}`,
      warehouseId,
    ])
    for (const q of quantities)
      await c.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'Bins', $3, 100, 100)`,
        [o, productId, q]
      )
    return o
  }
  const state = async (productId: string) => {
    const bins = await c.query<{ code: string; quantity: string }>(
      `SELECT sl.display_code AS code, ss.quantity FROM shelf_stock ss JOIN shelf_locations sl ON sl.id = ss.location_id
        WHERE ss.product_id = $1`,
      [productId]
    )
    const stock = await c.query<{ q: string }>(`SELECT inventory_quantity AS q FROM products WHERE id = $1`, [productId])
    return { stock: Number(stock.rows[0].q), bins: Object.fromEntries(bins.rows.map(b => [b.code, Number(b.quantity)])) }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    deduct = await import('@/lib/orders/inventory-deduct')
    restore = await import('@/lib/orders/order-stock')
    shelf = await import('@/lib/catalog/shelf')
  })
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query(`UPDATE warehouses SET is_default = false WHERE is_default`)
    main = await warehouse('M', true)
    north = await warehouse('N', false)
    nested.client = {
      query: (sql: string, params?: unknown[]) => c.query(SAVEPOINT[sql] ?? sql, params),
      release: () => {},
    } as unknown as PoolClient
  })
  afterEach(async () => {
    nested.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('takes the units from the fullest bin only, and a cancel puts them back there', async () => {
    const p = await product(12, [[main, 'A', 3], [main, 'B', 5], [main, 'C', 4]])
    const o = await order(null, p, [2])
    await deduct.deductOrderStock(o, {}, c)
    expect(await state(p)).toEqual({ stock: 10, bins: { A: 3, B: 3, C: 4 } })
    await restore.restoreOrderStock(o, c)
    expect(await state(p)).toEqual({ stock: 12, bins: { A: 3, B: 5, C: 4 } })
  })

  it("empties the order's own warehouse before the default one, and an emptied bin goes", async () => {
    const p = await product(20, [[main, 'A', 12], [north, 'B', 5], [north, 'C', 3]])
    await deduct.deductOrderStock(await order(north, p, [10]), {}, c)
    expect(await state(p)).toEqual({ stock: 10, bins: { A: 10 } })
  })

  it('takes what is there when more is sold than is shelved', async () => {
    const p = await product(30, [[main, 'A', 2], [main, 'B', 1]])
    await deduct.deductOrderStock(await order(null, p, [10]), {}, c)
    expect(await state(p)).toEqual({ stock: 20, bins: {} })
  })

  it('a cancel puts both lines back into the bin the sale emptied', async () => {
    const p = await product(5, [[north, 'A', 5]])
    const o = await order(north, p, [2, 3])
    await deduct.deductOrderStock(o, {}, c)
    expect(await state(p)).toEqual({ stock: 0, bins: {} })
    await restore.restoreOrderStock(o, c)
    expect(await state(p)).toEqual({ stock: 5, bins: { A: 5 } })
  })

  it('shelves part of the stock, adds to that bin and takes from it, and the stock stays as it is', async () => {
    const p = await product(100, [])
    const bin = await location(main, ['A', '01', 'A', 'S'], 'S')
    const adjust = async (change: number) => {
      await shelf.adjustStock(bin, p, null, null, change, 'test')
      return state(p)
    }
    expect(await adjust(5)).toEqual({ stock: 100, bins: { S: 5 } })
    expect(await adjust(3)).toEqual({ stock: 100, bins: { S: 8 } })
    expect(await adjust(-2.5)).toEqual({ stock: 100, bins: { S: 5.5 } })
    expect(await adjust(-5.5)).toEqual({ stock: 100, bins: {} })
  })

  it('moves units into a bin that already holds the product', async () => {
    const p = await product(12, [[main, 'A', 7], [main, 'B', 2.5]])
    const bins = await c.query<{ id: string }>(`SELECT location_id AS id FROM shelf_stock WHERE product_id = $1 ORDER BY quantity DESC`, [p])
    await shelf.moveStock(bins.rows[0].id, bins.rows[1].id, p, null, null, 4)
    expect(await state(p)).toEqual({ stock: 12, bins: { A: 3, B: 6.5 } })
  })

  it('counts a batch that lies on no shelf as stock, not an expired one, and sells from it', async () => {
    const p = await product(0, [])
    await c.query(`UPDATE products SET perishable = true WHERE id = $1`, [p])
    const bin = await location(main, ['A', '01', 'A', 'L'], 'L')
    const batch = (quantity: number, days: number, at: string | null) =>
      c.query(
        `INSERT INTO product_batches (product_id, lot_number, quantity, quantity_remaining, expiry_date, location_id)
         VALUES ($1, $2, $3, $3, CURRENT_DATE + $4::int, $5)`,
        [p, `LOT-${days}`, quantity, days, at]
      )
    await batch(5, 60, bin)
    await batch(20, 30, null)
    await batch(7, -1, null)
    await shelf.syncPerishableStock(c, p, null, null)
    expect(await state(p)).toEqual({ stock: 25, bins: { L: 5 } })
    // The lot that expires first goes first, and it's the one without a shelf.
    await deduct.deductOrderStock(await order(null, p, [22]), {}, c)
    expect(await state(p)).toEqual({ stock: 3, bins: { L: 3 } })
  })
})
