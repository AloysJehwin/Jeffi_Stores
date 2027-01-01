// @vitest-environment node
//
// DB-backed (jeffi_test): what an order earned, traced from its serial numbers and batches to the receipts they came in
// with, through the route and out of real stock movements.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { OrderProfit } from '@/lib/orders/profit'

type Flags = { perishable?: boolean; serialized?: boolean; cost?: number }
type Line = { product: string; quantity: number; total: number; pieces?: number; unit?: string }

describe.skipIf(!API_DB_ENABLED)('order profit (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let route: typeof import('@admin/app/api/(admin)/admin/orders/[id]/profit/route')
  let stock: typeof import('@/lib/orders/inventory-deduct')
  let all = ''
  let noSuppliers = ''
  let noMoney = ''
  const tag = uniqueSuffix()
  const made: Record<'orders' | 'products' | 'suppliers' | 'grns' | 'purchase_orders', string[]> = { orders: [], products: [], suppliers: [], grns: [], purchase_orders: [] }

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params))!.id
  const supplier = async (name: string) => {
    const id = await insert(`INSERT INTO suppliers (name) VALUES ($1)`, [`${name} ${tag}`])
    made.suppliers.push(id)
    return id
  }
  const product = async (name: string, f: Flags = {}) => {
    const id = await insert(
      `INSERT INTO products (name, slug, sku, base_price, inventory_quantity, perishable, serialized, cost_price, gst_percentage) VALUES ($1, $2, $2, 118, 100, $3, $4, $5, 18)`,
      [`${name} ${tag}`, `${name.toLowerCase()}-${tag}`, !!f.perishable, !!f.serialized, f.cost ?? null]
    )
    made.products.push(id)
    return id
  }
  /** A purchase order received whole, as admin/po/receive.ts writes it: pieces, and the price of one without tax. */
  const receipt = async (from: string, productId: string, pieces: number, unitCost: number, lot: string | null, serials: string[] = []) => {
    const n = made.grns.length + 1
    const po = await insert(`INSERT INTO purchase_orders (po_number, supplier_id, status) VALUES ($1, $2, 'received')`, [`PO-${tag}-${n}`, from])
    made.purchase_orders.push(po)
    const grn = await insert(`INSERT INTO grns (grn_number, po_id, supplier_id) VALUES ($1, $2, $3)`, [`GRN-${tag}-${n}`, po, from])
    made.grns.push(grn)
    await db.query(`INSERT INTO grn_items (grn_id, product_id, quantity_received, unit_cost, purchase_unit_factor) VALUES ($1, $2, $3, $4, 5)`, [grn, productId, pieces, unitCost])
    const batch = await insert(
      `INSERT INTO product_batches (product_id, lot_number, expiry_date, quantity, quantity_remaining, grn_id) VALUES ($1, $2, $3, $4, $4, $5)`,
      [productId, lot, `203${n}-01-01`, pieces, grn]
    )
    for (const s of serials.length ? serials : [null]) {
      if (s) await db.query(`INSERT INTO product_serials (product_id, batch_id, grn_id, serial_number) VALUES ($1, $2, $3, $4)`, [productId, batch, grn, s])
      await db.query(
        `INSERT INTO inventory_transactions (product_id, transaction_type, quantity_change, quantity_after, reference_type, reference_id, batch_id, lot_number, expiry_date, serial_number)
         VALUES ($1, 'purchase', $2, $2, 'grn', $3, $4, $5, $6, $7)`,
        [productId, s ? 1 : pieces, grn, batch, lot, `203${n}-01-01`, s]
      )
    }
  }
  const order = async (lines: Line[], o: { status?: string; payment?: string; coupon?: number; shipping?: number } = {}) => {
    const goods = lines.reduce((s, l) => s + l.total, 0)
    const id = await insert(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, discount_amount, shipping_amount) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [`PRF-${tag}-${made.orders.length}`, o.status ?? 'confirmed', o.payment ?? 'paid', goods, goods - (o.coupon ?? 0) + (o.shipping ?? 0), o.coupon ?? 0, o.shipping ?? 0]
    )
    made.orders.push(id)
    for (const l of lines) {
      const net = Math.round((l.total / 1.18) * 100) / 100
      await db.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, tax_amount, sold_unit, sold_unit_factor, base_quantity)
         VALUES ($1, $2, 'Line', $3, $4, $5, 18, $6, $7, $8, $9, $10)`,
        [id, l.product, l.quantity, l.total / l.quantity, l.total, net, l.total - net, l.unit ?? 'pcs', (l.pieces ?? l.quantity) / l.quantity, l.pieces ?? l.quantity]
      )
    }
    return id
  }
  const get = async (id: string, sid = all) => {
    const res = await route.GET(await apiRequest('GET', `http://localhost/api/admin/orders/${id}/profit`, { sid }), { params: Promise.resolve({ id }) })
    return { status: res.status, body: (await res.json()) as { profit: OrderProfit; canEditProducts: boolean } }
  }
  const listed = (productId: string, from: string, cost: number, preferred = false, inclusive = false) =>
    db.query(
      `INSERT INTO product_suppliers (product_id, supplier_id, unit_cost, currency, gst_inclusive, is_preferred, purchase_unit, purchase_unit_factor) VALUES ($1, $2, $3, public.store_currency(), $4, $5, 'box', 10)`,
      [productId, from, cost, inclusive, preferred]
    )

  let bolt = ''
  let nut = ''

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    route = await import('@admin/app/api/(admin)/admin/orders/[id]/profit/route')
    stock = await import('@/lib/orders/inventory-deduct')
    const auth = await import('@/lib/auth/auth-sessions')
    all = (await makeAdminSession(auth, FIXTURES.adminId, ['orders:read', 'financial:read', 'inventory:read'], 'manager')).sid
    noSuppliers = (await makeAdminSession(auth, FIXTURES.adminId, ['orders:read', 'financial:read'], 'manager')).sid
    noMoney = (await makeAdminSession(auth, FIXTURES.adminId, ['orders:read', 'inventory:read'], 'manager')).sid
    bolt = await supplier('Bolt House')
    nut = await supplier('Nut Works')
  })

  afterAll(async () => {
    const gone = (sql: string, ids: string[]) => db.query(sql, [ids]).catch(() => {})
    await gone(`DELETE FROM inventory_transactions WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM product_serials WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, made.orders)
    await gone(`DELETE FROM product_batches WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM product_suppliers WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM grn_items WHERE grn_id = ANY($1::uuid[])`, made.grns)
    await gone(`DELETE FROM grns WHERE id = ANY($1::uuid[])`, made.grns)
    await gone(`DELETE FROM purchase_orders WHERE id = ANY($1::uuid[])`, made.purchase_orders)
    await gone(`DELETE FROM products WHERE id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM suppliers WHERE id = ANY($1::uuid[])`, made.suppliers)
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('serial numbers cost what their own receipt says, each supplier on its own row', async () => {
    const p = await product('Drill', { serialized: true, cost: 999 })
    await receipt(bolt, p, 2, 50, null, [`A1-${tag}`, `A2-${tag}`])
    await receipt(nut, p, 1, 70, null, [`B1-${tag}`])
    const id = await order([{ product: p, quantity: 3, total: 354 }])
    await stock.deductOrderStock(id)
    const { status, body } = await get(id)
    expect(status).toBe(200)
    expect(body.profit).toMatchObject({ state: 'earned', basis: 'receipt', totals: { sales: 300, cost: 170, profit: 130 } })
    const parts = body.profit.lines[0].parts
    expect(parts.map(x => [x.pieces, x.unitCost, x.supplier?.id])).toEqual([[2, 50, bolt], [1, 70, nut]])
    expect(parts[0].serials.sort()).toEqual([`A1-${tag}`, `A2-${tag}`])
    expect(parts[1].receipt).toMatchObject({ number: `GRN-${tag}-2`, poNumber: `PO-${tag}-2` })
  })

  it("a sub-option costs what its supplier's list price less the discount comes to, to a hundredth of a paisa", async () => {
    const p = await product('Hose', { cost: 90 })
    const variant = await insert(`INSERT INTO product_variants (product_id, sku, variant_name, price, is_active, cost_price) VALUES ($1, $2, '20 m', 118, true, 80)`, [p, `H20-${tag}`])
    const red = await insert(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, is_active) VALUES ($1, $2, $3, 'Red', 118, true)`, [p, variant, `H20R-${tag}`])
    await db.query(
      `INSERT INTO product_suppliers (product_id, sub_variant_id, supplier_id, unit_cost, list_price, discount_pct, currency) VALUES ($1, $2, $3, 0.27, 0.4725, 42.5, public.store_currency())`,
      [p, red, nut]
    )
    const id = await order([{ product: p, quantity: 100, total: 118 }])
    const of = async (v: string | null, s: string | null) => {
      await db.query('UPDATE order_items SET variant_id = $2, sub_variant_id = $3 WHERE order_id = $1', [id, v, s])
      return (await get(id)).body.profit.lines[0]
    }
    expect(await of(variant, red)).toMatchObject({ cost: 27.17, parts: [{ from: 'supplier', supplier: { id: nut } }] })
    expect(await of(variant, null)).toMatchObject({ cost: 8000, parts: [{ from: 'price' }] })
  })

  it('a line out of two batches, one of them sold out and gone, still finds both receipts', async () => {
    const p = await product('Milk', { perishable: true })
    await receipt(bolt, p, 6, 10, `LOT-A-${tag}`)
    await receipt(nut, p, 20, 15, `LOT-B-${tag}`)
    const id = await order([{ product: p, quantity: 2, total: 236, pieces: 10, unit: 'pack' }])
    await stock.deductOrderStock(id)
    expect((await db.queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM product_batches WHERE product_id = $1`, [p]))!.n).toBe(1)
    const { profit } = (await get(id)).body
    expect(profit.lines[0].parts.map(x => [x.batch, x.pieces, x.unitCost, x.from])).toEqual([[`LOT-A-${tag}`, 6, 10, 'receipt'], [`LOT-B-${tag}`, 4, 15, 'receipt']])
    expect(profit.totals).toEqual({ sales: 200, cost: 120, profit: 80, margin: 0.4 })
  })

  it('the buying price without a trace, with everyone it can be bought from beside it', async () => {
    const p = await product('Screw', { cost: 6 })
    await listed(p, bolt, 5.9, true, true)
    await listed(p, nut, 4)
    const id = await order([{ product: p, quantity: 10, total: 118 }], { coupon: 11.8, shipping: 20, payment: 'unpaid' })
    const { profit } = (await get(id)).body
    expect(profit).toMatchObject({ state: 'expected', basis: 'price', estimate: false, delivery: 20, totals: { sales: 110, cost: 60, profit: 50 } })
    expect(profit.lines[0].suppliers.map(s => [s.id, s.unitCost, s.profit, s.best, s.preferred])).toEqual([[nut, 4, 50, true, false], [bolt, 5, 40, false, true]])
  })

  it('only supplier prices: an estimate at the preferred one; no price at all: no figures', async () => {
    const p = await product('Washer')
    await listed(p, bolt, 5, true)
    await listed(p, nut, 4)
    const none = await product('Mystery', { cost: 0 })
    const both = await order([{ product: p, quantity: 10, total: 118 }, { product: none, quantity: 1, total: 118 }])
    expect((await get(both)).body.profit).toMatchObject({ basis: 'supplier', estimate: true, costedLines: 1, lineCount: 2, totals: { sales: 100, cost: 50, profit: 50, margin: 0.5 } })
    const only = await order([{ product: none, quantity: 1, total: 118 }])
    expect((await get(only)).body.profit).toMatchObject({ totals: null, costedLines: 0 })
  })

  it('goods the store makes itself: the whole price is profit, but pieces that were bought in cost what was paid', async () => {
    const p = await product('Candle', { cost: 60 })
    await listed(p, bolt, 60, true)
    await db.query('UPDATE products SET made_by_us = true WHERE id = $1', [p])
    const own = (await get(await order([{ product: p, quantity: 2, total: 236 }]))).body.profit
    expect(own).toMatchObject({ basis: 'own', estimate: false, costedLines: 1, totals: { sales: 200, cost: 0, profit: 200, margin: 1 } })
    expect(own.lines[0]).toMatchObject({ suppliers: [], parts: [{ from: 'own', unitCost: 0, supplier: null }] })

    const q = await product('Wick', { cost: 10 })
    const mixed = (await get(await order([{ product: p, quantity: 1, total: 118 }, { product: q, quantity: 1, total: 118 }]))).body.profit
    expect(mixed).toMatchObject({ basis: 'price', costedLines: 2, totals: { sales: 200, cost: 10, profit: 190 } })

    const r = await product('Soap', { serialized: true, cost: 60 })
    await receipt(nut, r, 1, 40, null, [`S1-${tag}`])
    await db.query('UPDATE products SET made_by_us = true WHERE id = $1', [r])
    const id = await order([{ product: r, quantity: 1, total: 118 }])
    await stock.deductOrderStock(id)
    expect((await get(id)).body.profit).toMatchObject({ basis: 'receipt', totals: { sales: 100, cost: 40, profit: 60 } })
  })

  it('a cancelled order earned nothing', async () => {
    const id = await order([{ product: made.products[2], quantity: 1, total: 118 }], { status: 'cancelled', payment: 'unpaid' })
    expect((await get(id)).body.profit).toMatchObject({ state: 'cancelled', totals: null })
  })

  it('needs the money scope; without the suppliers’ one it names none', async () => {
    expect((await get(made.orders[0], noMoney)).status).toBe(403)
    const { body } = await get(made.orders[0], noSuppliers)
    expect(body.profit.totals?.cost).toBe(170)
    expect(JSON.stringify(body)).not.toMatch(/Bolt House|Nut Works|GRN-|PO-/)
    expect((await get(FIXTURES.product1)).status).toBe(404)
  })
})
