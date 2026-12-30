// @vitest-environment node
//
// DB-backed (jeffi_test): the lines of an order whose goods already left the stock change (an invoice corrected, items
// adjusted after an override). The difference is booked in pieces, both ways and once, in the transaction of the change.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const flags = vi.hoisted(() => ({ inventoryValidationEnabled: true }))
vi.mock('@/lib/catalog/site-controls', async orig => {
  const real = await orig<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), ...flags }) }
})
// The document service keeps its own copy of the helper; both run every case.
vi.mock('../../../../../document-service/src/lib/site-controls', async orig => ({
  ...(await orig<typeof import('../../../../../document-service/src/lib/site-controls')>()),
  getFeatureFlags: async () => ({ ...flags }),
}))
const COPIES = {
  'store-core': () => import('@/lib/orders/stock-correction'),
  'document-service': () => import('../../../../../document-service/src/lib/stock-correction'),
}

describe.skipIf(!API_DB_ENABLED)('stock correction of a changed order (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let sc: typeof import('@/lib/orders/stock-correction')
  let deduct: typeof import('@/lib/orders/inventory-deduct')
  let restore: typeof import('@/lib/orders/order-stock')
  let shelf: typeof import('@/lib/catalog/shelf')
  const tag = uniqueSuffix()
  const productIds: string[] = []
  const orderIds: string[] = []

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id
  const product = async (stock: number, kind: 'plain' | 'perishable' | 'serialized' = 'plain') => {
    const id = await insert(
      `INSERT INTO products (sku, name, slug, base_price, inventory_quantity, perishable, serialized) VALUES ($1, $1, $1, 10, $2, $3, $4)`,
      [`corr-${tag}-${productIds.length}`, stock, kind === 'perishable', kind === 'serialized']
    )
    productIds.push(id)
    await db.query(`INSERT INTO product_units (product_id, unit, factor, is_base) VALUES ($1, 'pc', 1, true), ($1, 'box', 10, false)`, [id])
    return id
  }
  // Boxes of ten pencils, or single pieces.
  const addLine = (c: { query: (sql: string, params?: any[]) => Promise<any> }, orderId: string, p: string, n: number, opts: { digital?: boolean; factor?: number } = {}) =>
    c.query(
      `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, buy_unit, sold_unit, sold_unit_factor, base_quantity, is_digital)
       VALUES ($1, $2, 'Pencils', $3::numeric, 100, $3::numeric * 100, $5, $5, $4::numeric, $3::numeric * $4::numeric, $6)`,
      [orderId, p, n, opts.factor ?? 10, (opts.factor ?? 10) === 1 ? 'pc' : 'box', !!opts.digital]
    )
  const order = async (lines: Array<{ p: string; n: number; digital?: boolean; factor?: number }>, status = 'processing') => {
    const id = await insert(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, source, invoice_number)
       VALUES ($1, $2, 'paid', 0, 0, 'offline', $1)`,
      [`${tag}-${orderIds.length}`, status]
    )
    orderIds.push(id)
    for (const l of lines) await addLine(db, id, l.p, l.n, l)
    return id
  }
  const setQty = (c: { query: (sql: string, params?: any[]) => Promise<any> }, orderId: string, p: string, n: number) =>
    c.query(`UPDATE order_items SET quantity = $3, base_quantity = $3 * sold_unit_factor WHERE order_id = $1 AND product_id = $2`, [orderId, p, n])
  // What a caller does: note the pieces, change the lines, book; one transaction.
  const change = (orderId: string, edit: (c: PoolClient) => Promise<unknown>) =>
    db.withTransaction(async c => {
      const held = await sc.piecesOnLines(c, orderId)
      await edit(c)
      await sc.bookStockCorrection(c, orderId, held)
    })
  const stock = async (p: string) => Number((await db.queryOne<any>(`SELECT inventory_quantity AS n FROM products WHERE id = $1`, [p]))!.n)
  const qty = async (orderId: string, p: string) =>
    Number((await db.queryOne<any>(`SELECT quantity AS n FROM order_items WHERE order_id = $1 AND product_id = $2`, [orderId, p]))!.n)
  const ledger = async (orderId: string) =>
    db.queryMany<any>(
      `SELECT transaction_type AS type, quantity_change::float AS qty, notes, lot_number AS lot, serial_number AS serial
         FROM inventory_transactions WHERE reference_type = 'order' AND reference_id = $1 ORDER BY created_at, quantity_change, serial_number`,
      [orderId]
    )
  // As the inventory overview counts units sold.
  const unitsSold = async (p: string) =>
    Number((await db.queryOne<any>(`SELECT COALESCE(-SUM(quantity_change), 0) AS n FROM inventory_transactions WHERE product_id = $1 AND transaction_type IN ('sale', 'return')`, [p]))!.n)
  // What each lot holds; a lot emptied and given back again can stand in more than one row.
  const batches = async (p: string) =>
    Object.fromEntries(
      (await db.queryMany<any>(`SELECT lot_number, SUM(quantity_remaining)::float AS q FROM product_batches WHERE product_id = $1 GROUP BY lot_number`, [p])).map(b => [b.lot_number, b.q])
    )

  /** What the goods of these orders cost the store in month `m`, all of it dated there: Finance and the P&L agree. */
  const costIn = async (m: string, ...ids: string[]) => {
    await db.query(`UPDATE orders SET created_at = $2 WHERE id = ANY($1::uuid[])`, [ids, `${m}-10T10:00:00Z`])
    await db.query(`UPDATE inventory_transactions SET created_at = $2 WHERE reference_id = ANY($1::uuid[])`, [ids, `${m}-20T10:00:00Z`])
    const range = { from: `${m}-01`, to: `${m}-28` }
    const { cogs } = await (await import('@/lib/finance/overview')).periodTotals(range, false)
    expect((await (await import('@/lib/payments/financial')).getPLReport(range.from, range.to)).totals.cogs).toBe(cogs)
    return cogs
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    deduct = await import('@/lib/orders/inventory-deduct')
    restore = await import('@/lib/orders/order-stock')
    shelf = await import('@/lib/catalog/shelf')
  })
  beforeEach(() => {
    flags.inventoryValidationEnabled = true
  })
  afterAll(async () => {
    await db.query(`DELETE FROM inventory_transactions WHERE reference_id = ANY($1::uuid[]) OR product_id = ANY($2::uuid[])`, [orderIds, productIds])
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orderIds])
    await db.query(`DELETE FROM product_serials WHERE product_id = ANY($1::uuid[])`, [productIds])
    await db.query(`DELETE FROM product_batches WHERE product_id = ANY($1::uuid[])`, [productIds])
    await db.query(`DELETE FROM product_units WHERE product_id = ANY($1::uuid[])`, [productIds])
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [productIds])
    await endPool()
  })

  describe.each(Object.keys(COPIES) as (keyof typeof COPIES)[])('%s copy', copy => {
    beforeAll(async () => {
      sc = await COPIES[copy]()
    })

    it('gives fewer pieces back and takes more out, once each, and refuses what is not there in the sale’s words', async () => {
      const p = await product(40)
      const id = await order([{ p, n: 3 }])
      await deduct.deductOrderStock(id)
      expect(await stock(p)).toBe(10)

      // Three boxes become two: ten pieces back, on the order, with the note that says it is a correction.
      await change(id, c => setQty(c, id, p, 2))
      expect(await stock(p)).toBe(20)
      expect(await ledger(id)).toEqual([
        { type: 'sale', qty: -30, notes: null, lot: null, serial: null },
        { type: 'return', qty: 10, notes: sc.CORRECTION, lot: null, serial: null },
      ])
      expect(await unitsSold(p)).toBe(20)
      // The same save again books nothing.
      await change(id, c => setQty(c, id, p, 2))
      expect(await stock(p)).toBe(20)
      expect(await ledger(id)).toHaveLength(2)

      // Two become four: twenty more go out.
      await change(id, c => setQty(c, id, p, 4))
      expect(await stock(p)).toBe(0)
      expect((await ledger(id)).at(-1)).toMatchObject({ type: 'sale', qty: -20, notes: sc.CORRECTION })
      expect(await unitsSold(p)).toBe(40)
      await change(id, c => setQty(c, id, p, 4))
      expect(await ledger(id)).toHaveLength(3)

      // Five with nothing left: refused, and the line and the stock stay as they were.
      const refused = await change(id, c => setQty(c, id, p, 5)).catch(e => e)
      expect(refused.code).toBe('OUT_OF_STOCK')
      expect(refused.message).toBe('Insufficient stock for "Pencils" — available: 0, required: 10')
      expect(sc.stockCorrectionRefusal(refused)).toEqual({ error: refused.message, code: 'OUT_OF_STOCK' })
      expect(await qty(id, p)).toBe(4)
      expect(await stock(p)).toBe(0)
      expect(await ledger(id)).toHaveLength(3)
    })

    it('puts a line taken out back whole and takes a new line out whole', async () => {
      const a = await product(50)
      const b = await product(50)
      const id = await order([{ p: a, n: 2 }])
      await deduct.deductOrderStock(id)
      await change(id, async c => {
        await c.query(`DELETE FROM order_items WHERE order_id = $1`, [id])
        await addLine(c, id, b, 3)
      })
      expect([await stock(a), await stock(b)]).toEqual([50, 20])
      await change(id, async () => {})
      expect([await stock(a), await stock(b)]).toEqual([50, 20])
    })

    it('books nothing where the goods never left, for a digital line, for a cancelled order or without stock checks', async () => {
      const p = await product(40)
      const d = await product(5)
      const untaken = await order([{ p, n: 3 }], 'confirmed')
      await change(untaken, c => setQty(c, untaken, p, 1))
      expect(await stock(p)).toBe(40)
      expect(await ledger(untaken)).toEqual([])

      const mixed = await order([{ p, n: 1 }, { p: d, n: 1, digital: true }])
      await deduct.deductOrderStock(mixed)
      await change(mixed, c => setQty(c, mixed, d, 3))
      expect([await stock(p), await stock(d)]).toEqual([30, 5])

      await db.query(`UPDATE orders SET status = 'cancelled' WHERE id = $1`, [mixed])
      await restore.restoreOrderStock(mixed)
      await change(mixed, c => setQty(c, mixed, p, 4))
      expect(await stock(p)).toBe(40)

      const off = await order([{ p, n: 1 }])
      await deduct.deductOrderStock(off)
      flags.inventoryValidationEnabled = false
      await change(off, c => setQty(c, off, p, 3))
      expect(await stock(p)).toBe(30)
    })

    it('after a correction, a cancellation gives back what is still out, and a return is not given back twice', async () => {
      const p = await product(40)
      const id = await order([{ p, n: 3 }])
      await deduct.deductOrderStock(id)
      await change(id, c => setQty(c, id, p, 2))
      expect(await stock(p)).toBe(20)
      await restore.restoreOrderStock(id)
      expect(await stock(p)).toBe(40)
      await restore.restoreOrderStock(id)
      expect(await stock(p)).toBe(40)

      // One box comes back with a return, then the invoice is cut to the two that stayed: no second ten.
      const q = await product(40)
      const kept = await order([{ p: q, n: 3 }])
      await deduct.deductOrderStock(kept)
      const line = (await db.queryOne<any>(`SELECT id FROM order_items WHERE order_id = $1`, [kept]))!.id
      await restore.restoreOrderStock(kept, undefined, [{ orderItemId: line, quantity: 1 }])
      expect(await stock(q)).toBe(20)
      await change(kept, c => setQty(c, kept, q, 2))
      expect(await stock(q)).toBe(20)
    })

    it('keeps the cost of the pieces that stayed, and weighs a later return on what the invoice then holds', async () => {
      // A month in which nothing else was sold; a box costs the store 40.
      const m = copy === 'store-core' ? '2016-02' : '2016-03'
      const p = await product(200)
      await db.query(`UPDATE products SET cost_price = 4 WHERE id = $1`, [p])
      const halved = await order([{ p, n: 10 }])
      const cut = await order([{ p, n: 3 }])
      for (const id of [halved, cut]) await deduct.deductOrderStock(id)
      expect(await costIn(m, halved, cut)).toBe(13 * 40)
      await change(halved, c => setQty(c, halved, p, 5))
      expect(await costIn(m, halved, cut)).toBe(8 * 40)
      await change(cut, c => setQty(c, cut, p, 2))
      expect(await costIn(m, halved, cut)).toBe(7 * 40)

      // One of the two boxes comes back; then two more go out on the other invoice.
      const line = (await db.queryOne<any>(`SELECT id FROM order_items WHERE order_id = $1`, [cut]))!.id
      await restore.restoreOrderStock(cut, undefined, [{ orderItemId: line, quantity: 1 }])
      expect(await costIn(m, halved, cut)).toBe(6 * 40)
      await change(halved, c => setQty(c, halved, p, 7))
      expect(await costIn(m, halved, cut)).toBe(8 * 40)
    })

    it('gives batch pieces back to a batch they came from and takes more as the sale takes them', async () => {
      const p = await product(0, 'perishable')
      const batch = (lot: string, quantity: number, days: number) =>
        db.query(
          `INSERT INTO product_batches (product_id, lot_number, quantity, quantity_remaining, expiry_date) VALUES ($1, $2, $3, $3, CURRENT_DATE + $4::int)`,
          [p, lot, quantity, days]
        )
      await batch('EARLY', 15, 10)
      await batch('LATE', 20, 60)
      await shelf.syncPerishableStock(null, p, null, null)
      const id = await order([{ p, n: 1 }])
      await deduct.deductOrderStock(id)
      expect(await batches(p)).toEqual({ EARLY: 5, LATE: 20 })

      // Three boxes: twenty more, the lot that expires first first.
      await change(id, c => setQty(c, id, p, 3))
      expect(await batches(p)).toEqual({ LATE: 5 })
      expect(await stock(p)).toBe(5)
      expect(await unitsSold(p)).toBe(30)
      await change(id, c => setQty(c, id, p, 3))
      expect(await stock(p)).toBe(5)

      // Two: ten back to the lot the sale took them from, made again since it was emptied.
      await change(id, c => setQty(c, id, p, 2))
      expect(await batches(p)).toEqual({ EARLY: 10, LATE: 5 })
      expect(await stock(p)).toBe(15)
      expect((await ledger(id)).at(-1)).toMatchObject({ type: 'return', qty: 10, lot: 'EARLY', notes: sc.CORRECTION })
      await change(id, c => setQty(c, id, p, 2))
      expect(await stock(p)).toBe(15)

      // A cancellation then brings each lot back to what it held.
      await restore.restoreOrderStock(id)
      expect(await batches(p)).toEqual({ EARLY: 15, LATE: 20 })
    })

    it('gives a serial back to stock and refuses more, since serial numbers have to be picked', async () => {
      const p = await product(0, 'serialized')
      const b = await insert(`INSERT INTO product_batches (product_id, lot_number, quantity, quantity_remaining) VALUES ($1, 'SER', 3, 3)`, [p])
      for (const s of ['S1', 'S2', 'S3'])
        await db.query(`INSERT INTO product_serials (product_id, batch_id, serial_number) VALUES ($1, $2, $3)`, [p, b, `${s}-${p}`])
      await shelf.syncPerishableStock(null, p, null, null)
      const id = await order([{ p, n: 2, factor: 1 }])
      await deduct.deductOrderStock(id)
      const sold = async () => (await db.queryMany<any>(`SELECT serial_number FROM product_serials WHERE product_id = $1 AND status = 'sold'`, [p])).map(r => r.serial_number)
      const [first, second] = await sold()
      expect(second).toBeDefined()

      await change(id, c => setQty(c, id, p, 1))
      const back = (await ledger(id)).at(-1)
      expect(back).toMatchObject({ type: 'return', qty: 1, notes: sc.CORRECTION })
      expect([first, second]).toContain(back.serial)
      expect(await sold()).toEqual([first, second].filter(s => s !== back.serial))
      expect(await stock(p)).toBe(2)
      await change(id, c => setQty(c, id, p, 1))
      expect(await stock(p)).toBe(2)

      const refused = await change(id, c => setQty(c, id, p, 2)).catch(e => e)
      expect(refused.message).toBe('Serial numbers for "Pencils" — expected 1 serial number(s), got 0')
      expect(sc.stockCorrectionRefusal(refused)).toEqual({ error: refused.message })
      expect(await qty(id, p)).toBe(1)
      expect(await sold()).toHaveLength(1)
    })
  })

  it('lets a correction draft count what its invoice still holds, and a plain draft only what is on hand (document service)', async () => {
    const { availableToInvoice } = await import('../../../../../document-service/src/lib/invoice-stock')
    const p = await product(40)
    const id = await order([{ p, n: 3 }])
    await deduct.deductOrderStock(id)
    const draft = await insert(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, source, draft_of_id) VALUES ($1, 'draft', 'unpaid', 0, 0, 'offline', $2)`,
      [`${tag}-AMD`, id]
    )
    orderIds.push(draft)
    const plain = await order([{ p, n: 1 }], 'draft')
    await db.withTransaction(async c => {
      expect(await availableToInvoice(c, draft, { product_id: p })).toBe(40)
      expect(await availableToInvoice(c, id, { product_id: p })).toBe(40)
      expect(await availableToInvoice(c, plain, { product_id: p })).toBe(10)
    })
  })

  it('an order set back to Confirmed and adjusted books its difference when the change applies, once, or not at all', async () => {
    sc = await COPIES['store-core']()
    const adj = await import('@/lib/orders/adjustments')
    const p = await product(40)
    const id = await order([{ p, n: 3 }])
    await deduct.deductOrderStock(id)
    // "Override" back to Confirmed: the goods stay taken.
    await db.query(`UPDATE orders SET status = 'confirmed' WHERE id = $1`, [id])
    const line = (await db.queryOne<{ id: string }>(`SELECT id FROM order_items WHERE order_id = $1`, [id]))!.id
    const propose = async (n: number) => (await adj.createAdjustment({ orderId: id, lines: [{ orderItemId: line, action: 'quantity', quantity: n }], settlePayment: false })).id
    const close = (a: string) => db.query(`UPDATE order_adjustments SET status = 'cancelled' WHERE id = $1`, [a])

    const fewer = await propose(2)
    expect(await stock(p)).toBe(10)
    expect(await adj.applyAdjustment(fewer)).toEqual({ applied: true })
    expect(await stock(p)).toBe(20)
    expect((await ledger(id)).at(-1)).toMatchObject({ type: 'return', qty: 10, notes: sc.CORRECTION })
    expect(await adj.applyAdjustment(fewer)).toEqual({ applied: false, reason: 'already_applied' })
    expect(await stock(p)).toBe(20)
    await db.query(`UPDATE products SET cost_price = 4 WHERE id = $1`, [p])
    expect(await costIn('2016-04', id)).toBe(2 * 40)

    // Staff hear it when they make the change; nothing is written.
    await expect(propose(5)).rejects.toMatchObject({ status: 409, message: 'Insufficient stock for "Pencils" — available: 20, required: 30' })
    expect(await stock(p)).toBe(20)
    expect(await qty(id, p)).toBe(2)
    expect(await db.queryOne(`SELECT 1 FROM order_adjustments WHERE order_id = $1 AND status = 'pending_customer'`, [id])).toBeNull()

    // Sold elsewhere before the customer agrees: refused, nothing written, until the stock is back.
    const more = await propose(3)
    await db.query(`UPDATE products SET inventory_quantity = 5 WHERE id = $1`, [p])
    expect(await adj.adjustmentStockRefusal(more)).toBe('Insufficient stock for "Pencils" — available: 5, required: 10')
    expect(await adj.applyAdjustment(more)).toEqual({ applied: false, reason: 'out_of_stock' })
    expect(await qty(id, p)).toBe(2)
    expect(await stock(p)).toBe(5)
    expect(await ledger(id)).toHaveLength(2)
    await db.query(`UPDATE products SET inventory_quantity = 20 WHERE id = $1`, [p])
    expect(await adj.adjustmentStockRefusal(more)).toBeNull()
    expect(await adj.applyAdjustment(more)).toEqual({ applied: true })
    expect(await qty(id, p)).toBe(3)
    expect(await stock(p)).toBe(10)
    expect((await ledger(id)).at(-1)).toMatchObject({ type: 'sale', qty: -10, notes: sc.CORRECTION })

    // An order whose goods were never taken: nothing booked; they go when it is processed.
    const fresh = await order([{ p, n: 1 }], 'confirmed')
    const freshLine = (await db.queryOne<{ id: string }>(`SELECT id FROM order_items WHERE order_id = $1`, [fresh]))!.id
    const a = (await adj.createAdjustment({ orderId: fresh, lines: [{ orderItemId: freshLine, action: 'quantity', quantity: 9 }], settlePayment: false })).id
    expect(await adj.applyAdjustment(a)).toEqual({ applied: true })
    expect(await stock(p)).toBe(10)
    expect(await ledger(fresh)).toEqual([])
    await close(a)
  })

  it('staff record the yes of a customer who has not paid: the total follows the change both ways, no money moves, once', async () => {
    sc = await COPIES['store-core']()
    const adj = await import('@/lib/orders/adjustments')
    const decision = await import('@/lib/orders/adjustment-decision')
    const adminId = crypto.randomUUID()
    const p = await product(40)
    const id = await order([{ p, n: 3 }])
    await deduct.deductOrderStock(id)
    // A bank transfer still awaited; set back to Confirmed after an override, the goods stay taken.
    await db.query(`UPDATE orders SET status = 'confirmed', payment_status = 'unpaid', payment_mode = 'bank_transfer', subtotal = 300, total_amount = 300 WHERE id = $1`, [id])
    const line = (await db.queryOne<{ id: string }>(`SELECT id FROM order_items WHERE order_id = $1`, [id]))!.id
    // "Settle payment" left on, as staff leave it.
    const propose = (n: number) => adj.createAdjustment({ orderId: id, lines: [{ orderItemId: line, action: 'quantity', quantity: n }], settlePayment: true })
    const row = (a: string) => db.queryOne<any>(`SELECT status, settlement_type, refund_status, old_total::float, new_total::float FROM order_adjustments WHERE id = $1`, [a])
    const theOrder = () => db.queryOne<any>(`SELECT total_amount::float AS total, payment_status FROM orders WHERE id = $1`, [id])

    // The transfer the customer has yet to make, and a card payment they once began over the old total.
    await db.query(
      `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status)
       VALUES ($1, 'bank_transfer', 'bank_transfer', $2, 300, 'pending'), ($1, 'razorpay', 'razorpay', $3, 300, 'pending')`,
      [id, `BANK-${tag}`, `order_${tag}`]
    )
    const due = async () => (await db.queryMany<{ amount: number }>(`SELECT amount::float AS amount FROM payments WHERE order_id = $1 ORDER BY payment_gateway`, [id])).map(r => r.amount)

    const fewer = await propose(1)
    expect(fewer.preview).toMatchObject({ settlementType: 'none', unpaid: true, oldTotal: 300, newTotal: 100, netDiff: -200 })
    expect(await decision.agreeForCustomer(fewer.id, id, adminId)).toEqual({ ok: true, settlement: 'none' })
    expect(await row(fewer.id)).toMatchObject({ status: 'applied', settlement_type: 'none', refund_status: null, old_total: 300, new_total: 100 })
    expect(await theOrder()).toEqual({ total: 100, payment_status: 'unpaid' })
    expect(await due()).toEqual([100, 300])
    expect(await stock(p)).toBe(30)
    expect((await ledger(id)).at(-1)).toMatchObject({ type: 'return', qty: 20, notes: sc.CORRECTION })
    // Recorded twice (two staff, a double click): nothing more happens.
    expect(await decision.agreeForCustomer(fewer.id, id, adminId)).toEqual({ ok: false, status: 409, error: 'This change is no longer open.' })
    expect(await stock(p)).toBe(30)
    expect(await ledger(id)).toHaveLength(2)

    const more = await propose(4)
    expect(more.preview).toMatchObject({ settlementType: 'none', unpaid: true, oldTotal: 100, newTotal: 400 })
    expect(await decision.agreeForCustomer(more.id, id, adminId)).toEqual({ ok: true, settlement: 'none' })
    expect(await decision.agreeForCustomer(more.id, id, adminId)).toMatchObject({ ok: false, status: 409 })
    expect(await theOrder()).toEqual({ total: 400, payment_status: 'unpaid' })
    expect(await due()).toEqual([400, 300])
    expect(await stock(p)).toBe(0)
    expect(await ledger(id)).toHaveLength(3)
    expect((await ledger(id)).at(-1)).toMatchObject({ type: 'sale', qty: -30, notes: sc.CORRECTION })

    // Paid: fewer items still owe a refund, which staff issue; more items the customer pays online themselves.
    await db.query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [id])
    const refund = await propose(2)
    expect(refund.preview).toMatchObject({ settlementType: 'refund', unpaid: false, netDiff: -200 })
    expect(await decision.agreeForCustomer(refund.id, id, adminId)).toEqual({ ok: true, settlement: 'refund_pending' })
    expect(await row(refund.id)).toMatchObject({ status: 'applied', refund_status: 'pending' })
    // Paid by now: what is owed back is a refund of its own.
    expect(await due()).toEqual([400, 300])
    expect(await stock(p)).toBe(20)
    const collect = await propose(3)
    expect(collect.preview.settlementType).toBe('collect')
    expect(await decision.agreeForCustomer(collect.id, id, adminId)).toEqual({ ok: false, status: 409, error: decision.PAYS_ONLINE })
    expect(await row(collect.id)).toMatchObject({ status: 'pending_customer' })
    expect(await stock(p)).toBe(20)
    expect(await ledger(id)).toHaveLength(4)
    await db.query(`UPDATE order_adjustments SET status = 'cancelled' WHERE id = $1`, [collect.id])
  })
})
