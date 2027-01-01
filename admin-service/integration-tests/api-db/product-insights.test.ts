// @vitest-environment node
//
// DB-backed (jeffi_test): every figure of a product's analysis page, out of a made-up product with two price changes, a
// pack unit, a coupon, a part return, a full refund and a cancelled order; and its profit against the orders' own.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import type { ProductAnalytics } from '@/lib/shared/admin-product-analytics'

type Line = { product: string; variant?: string; qty: number; total: number; factor?: number }
type Made = { days: number; status?: string; payment?: string; coupon?: number; email?: string | null; at?: string }

describe.skipIf(!API_DB_ENABLED)('product analysis (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let analytics: typeof import('@/lib/shared/admin-product-analytics')
  let orderProfits: typeof import('@/lib/orders/profit-queries')
  const tag = uniqueSuffix()
  const made: Record<'orders' | 'products' | 'suppliers' | 'grns', string[]> = { orders: [], products: [], suppliers: [], grns: [] }
  const mail = (who: string) => `${who}-${tag}@example.com`

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params))!.id
  /** Noon of the store's day, `days` days back. */
  const noon = (n: number) => `(((now() AT TIME ZONE public.store_tz())::date - ${n})::timestamp + interval '12 hours') AT TIME ZONE public.store_tz()`

  const product = async (name: string, o: { price?: number; cost?: number | null; stock?: number; variants?: boolean } = {}) => {
    const price = o.price ?? 118
    const id = await insert(
      `INSERT INTO products (name, slug, sku, base_price, price_ex_gst, cost_price, inventory_quantity, gst_percentage, has_variants, is_active, created_at)
       VALUES ($1, $1, $1, $2, $3, $4, $5, 18, $6, true, ${noon(60)})`,
      [`pa-${name}-${tag}`, price, price / 1.18, o.cost ?? null, o.stock ?? 0, !!o.variants]
    )
    made.products.push(id)
    return id
  }
  /** What was just saved happened at noon, `days` days back. */
  const dated = (id: string, days: number) => db.query(`UPDATE price_versions SET recorded_at = ${noon(days)} WHERE product_id = $1 AND recorded_at > now() - interval '1 hour'`, [id])
  const reprice = async (id: string, price: number, days: number) => {
    await db.query(`UPDATE products SET base_price = $2, price_ex_gst = $3 WHERE id = $1`, [id, price, price / 1.18])
    await dated(id, days)
  }
  const order = async (lines: Line[], o: Made) => {
    const goods = lines.reduce((s, l) => s + l.total, 0)
    const id = await insert(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, discount_amount, customer_name, customer_email, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'Test Buyer', $7, ${o.at ?? noon(o.days)})`,
      [`PA-${tag}-${made.orders.length}`, o.status ?? 'delivered', o.payment ?? 'paid', goods, goods - (o.coupon ?? 0), o.coupon ?? 0, o.email ?? null]
    )
    made.orders.push(id)
    for (const l of lines) {
      const net = Math.round((l.total / 1.18) * 100) / 100
      await db.query(
        `INSERT INTO order_items (order_id, product_id, variant_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, tax_amount, sold_unit, sold_unit_factor, base_quantity)
         VALUES ($1, $2, $3, 'Line', $4, $5, $6, 18, $7, $8, $9, $10, $11)`,
        [id, l.product, l.variant ?? null, l.qty, l.total / l.qty, l.total, net, l.total - net, l.factor ? 'box' : 'pcs', l.factor ?? 1, l.qty * (l.factor ?? 1)]
      )
    }
    return id
  }
  const moved = (productId: string, orderId: string, type: 'sale' | 'return', pieces: number) =>
    db.query(
      `INSERT INTO inventory_transactions (product_id, transaction_type, quantity_change, quantity_after, reference_type, reference_id) VALUES ($1, $2, $3, 0, 'order', $4)`,
      [productId, type, type === 'sale' ? -pieces : pieces, orderId]
    )
  const all = { money: true, stock: true }
  const read = async (id: string, days = 30, see = all, item?: string) => (await analytics.getProductAnalyticsData(id, days, see, item)) as ProductAnalytics

  let drill = ''
  let other = ''
  const orders: Record<string, string> = {}

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    analytics = await import('@/lib/shared/admin-product-analytics')
    orderProfits = await import('@/lib/orders/profit-queries')

    drill = await product('drill', { cost: 55, stock: 36 })
    await dated(drill, 60)
    await reprice(drill, 141.6, 20)
    await db.query(`UPDATE products SET cost_price = 60 WHERE id = $1`, [drill])
    await dated(drill, 9)
    await reprice(drill, 129.8, 2)
    other = await product('other', { price: 141.6, cost: 10 })

    orders.before = await order([{ product: drill, qty: 2, total: 236 }], { days: 40, email: mail('a') })
    orders.plain = await order([{ product: drill, qty: 3, total: 354 }], { days: 25, email: mail('a') })
    orders.box = await order([{ product: drill, qty: 1, total: 1200, factor: 10 }], { days: 15, email: mail('b') })
    orders.coupon = await order([{ product: drill, qty: 2, total: 283.2 }, { product: other, qty: 2, total: 283.2 }], { days: 10, coupon: 56.64, email: mail('c') })
    orders.cancelled = await order([{ product: drill, qty: 5, total: 708 }], { days: 8, status: 'cancelled', email: mail('d') })
    orders.unpaid = await order([{ product: drill, qty: 7, total: 991.2 }], { days: 8, status: 'pending', payment: 'pending', email: mail('e') })
    // One of two pieces back: its money and its stock.
    orders.part = await order([{ product: drill, qty: 2, total: 283.2 }], { days: 12, email: mail('a') })
    await moved(drill, orders.part, 'sale', 2)
    await moved(drill, orders.part, 'return', 1)
    await db.query(
      `INSERT INTO payments (order_id, amount, status, payment_method, gateway_response) VALUES ($1, 283.2, 'paid', 'upi', $2::jsonb)`,
      [orders.part, JSON.stringify({ partial_refunds: [{ id: `r-${tag}`, amount: 141.6, at: '2026-12-25T10:00:00Z' }] })]
    )
    const item = (await db.queryOne<{ id: string }>(`SELECT id FROM order_items WHERE order_id = $1`, [orders.part]))!.id
    const request = await insert(`INSERT INTO return_requests (order_id, type, status, reason) VALUES ($1, 'refund', 'completed', 'damaged')`, [orders.part])
    await db.query(`INSERT INTO return_request_items (return_request_id, order_item_id, product_id, quantity, unit_price, refund_amount) VALUES ($1, $2, $3, 1, 141.6, 141.6)`, [request, item, drill])
    // Sent back whole and refunded, but one of the four never reached the shelf.
    orders.back = await order([{ product: drill, qty: 4, total: 566.4 }], { days: 5, status: 'returned', payment: 'refunded', email: mail('f') })
    await moved(drill, orders.back, 'sale', 4)
    await moved(drill, orders.back, 'return', 3)
    orders.counter = await order([{ product: drill, qty: 1, total: 129.8 }], { days: 1 })

    await db.query(`INSERT INTO product_views (product_id, session_id, created_at) SELECT $1, 's' || (g % 10), ${noon(3)} FROM generate_series(1, 20) g`, [drill])
    await db.query(`INSERT INTO product_views (product_id, session_id, created_at) SELECT $1, 's' || g, ${noon(33)} FROM generate_series(1, 10) g`, [drill])
    await db.query(`INSERT INTO cart_items (product_id, quantity, price_at_addition, created_at) SELECT $1, 1, 100, ${noon(4)} FROM generate_series(1, 3)`, [drill])
    await db.query(`INSERT INTO wishlist_items (product_id, created_at) VALUES ($1, ${noon(6)}), ($1, ${noon(45)}), ($1, ${noon(200)})`, [drill])
    await db.query(
      `INSERT INTO product_reviews (product_id, rating, is_approved, created_at) VALUES ($1, 5, true, ${noon(5)}), ($1, 4, true, ${noon(100)}), ($1, 1, false, ${noon(5)})`,
      [drill]
    )
  })

  afterAll(async () => {
    const gone = (sql: string, ids: string[]) => db.query(sql, [ids]).catch(() => {})
    await gone(`DELETE FROM inventory_transactions WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM cart_items WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM return_requests WHERE order_id = ANY($1::uuid[])`, made.orders)
    await gone(`DELETE FROM payments WHERE order_id = ANY($1::uuid[])`, made.orders)
    await gone(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, made.orders)
    await gone(`DELETE FROM product_serials WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM product_batches WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM grn_items WHERE grn_id = ANY($1::uuid[])`, made.grns)
    await gone(`DELETE FROM grns WHERE id = ANY($1::uuid[])`, made.grns)
    await gone(`DELETE FROM product_suppliers WHERE product_id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM products WHERE id = ANY($1::uuid[])`, made.products)
    await gone(`DELETE FROM suppliers WHERE id = ANY($1::uuid[])`, made.suppliers)
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('counts sales in pieces, without the cancelled, the unpaid and the refunded order, against the 30 days before', async () => {
    const d = await read(drill)
    // 3 + a box of 10 + 2 + 2 + 1
    expect(d.totals).toMatchObject({ orders: 5, quantitySold: 18, revenue: 2250.2, views: 20, uniqueViewers: 10, cartAdds: 3, activeCarts: 3, conversionRate: 25, cartConversionRate: 62.5 })
    // The coupon of 56.64 was half this product's.
    expect(d.totals.avgPrice).toBeCloseTo((2250.2 - 28.32) / 18, 6)
    expect(d.before).toMatchObject({ orders: 1, quantitySold: 2, revenue: 236, avgPrice: 118, views: 10, uniqueViewers: 10, conversionRate: 10 })
    // a had bought before, b and c are new; nobody knows who bought at the counter.
    expect(d.customers).toEqual({ people: 3, returning: 1, before: { people: 1, returning: 0 } })
    expect(d.timeSeries).toHaveLength(30)
    expect([d.timeSeries[0].date, d.timeSeries.at(-1)!.date]).toEqual([d.period.from, d.period.to])
    expect(d.timeSeries.reduce((s, r) => s + r.orders, 0)).toBe(5)
    expect(d.timeSeries.reduce((s, r) => s + r.views, 0)).toBe(20)
    expect(d.recentBuyers).toHaveLength(6)
    expect(d.recentBuyers.find(b => b.total === 1200)!.quantity).toBe(10)
  })

  it('earns what the orders say: refunds and goods back taken off, a lost piece still paid for', async () => {
    const d = await read(drill)
    // Sales without tax 300 + 1016.95 + 216 + 120 + 110 + 0, goods 180 + 600 + 120 + 60 + 60 + 60 (the lost one).
    expect(d.profit!.now).toMatchObject({ profit: 682.95, costPerPiece: 60, discount: 28.32, lines: 5, costedLines: 5 })
    expect(d.profit!.now.margin).toBeCloseTo(682.95 / 1762.95, 6)
    expect(d.profit!.now.discountShare).toBeCloseTo(28.32 / 2250.2, 6)
    expect(d.profit!.before).toMatchObject({ profit: 80, margin: 0.4, discount: 0 })
    // The order's own page says the same.
    let sum = 0
    for (const k of ['plain', 'box', 'part', 'counter']) sum += (await orderProfits.loadOrderProfit(orders[k]))!.totals!.profit
    const lines = (await orderProfits.loadOrderProfit(orders.coupon))!.lines
    sum += lines.find(l => l.productId === drill)!.profit!
    expect(sum - 60).toBeCloseTo(682.95, 2)
  })

  it('tells the price, its changes, its range, and what was got against what was shown', async () => {
    const p = (await read(drill)).price!
    expect(p.items).toHaveLength(1)
    expect(p.figures).toMatchObject({ now: 129.8, before: 118, changes: 2, changesBefore: 0, low: 118, high: 141.6, last: { from: 141.6, to: 129.8, change: -8.3 } })
    expect(p.figures.got).toBeCloseTo((2250.2 - 28.32) / 18, 6)
    // 3 at 118, 14 at 141.60, 1 at 129.80
    expect(p.figures.shown).toBeCloseTo((354 + 14 * 141.6 + 129.8) / 18, 6)
    expect(p.figures.gotBefore).toBe(118)
  })

  it('draws the sales with the price as steps, and the margin from the versions', async () => {
    const d = await read(drill)
    const p = d.price!
    const day = (n: number) => d.timeSeries[29 - n].date
    expect(p.bucket).toBe('day')
    expect(p.bars).toHaveLength(30)
    expect(p.bars.filter(b => b.units).map(b => [b.from, b.units])).toEqual([[day(25), 3], [day(15), 10], [day(12), 2], [day(10), 2], [day(1), 1]])
    expect(p.line).toEqual([{ day: day(29), value: 118 }, { day: day(20), value: 141.6 }, { day: day(2), value: 129.8 }])
    expect(p.marks.map(m => [m.day, m.from, m.to, m.change])).toEqual([[day(20), 118, 141.6, 20], [day(2), 141.6, 129.8, -8.3]])
    expect(p.margin!.selling.map(s => s.value)).toEqual([100, 120, 110])
    expect(p.margin!.buying).toEqual([{ day: day(29), value: 55 }, { day: day(9), value: 60 }])
    const half = await read(drill, 180)
    expect(half.price!.bucket).toBe('week')
    expect(half.price!.bars.reduce((s, b) => s + b.units, 0)).toBe(20)
    expect(half.price!.bars.at(-1)).toMatchObject({ to: d.period.to, units: 1 })
  })

  it('weighs 14 days before against 14 after each change, and waits for a new price', async () => {
    const [second, first] = (await read(drill)).price!.effects
    expect(first).toMatchObject({ from: 118, to: 141.6, change: 20, again: null, before: { days: 14 }, after: { days: 14 } })
    expect(first.before!.units).toBeCloseTo(3 / 14, 6)
    expect(first.before!.revenue).toBeCloseTo(354 / 14, 2)
    expect(first.before!.profit).toBeCloseTo(120 / 14, 2)
    // The box, the coupon order and the part return.
    expect(first.after!.units).toBeCloseTo(1, 6)
    expect(first.after!.revenue).toBeCloseTo(1766.4 / 14, 2)
    expect(first.after!.profit).toBeCloseTo((416.95 + 96 + 60) / 14, 2)
    expect(second).toMatchObject({ from: 141.6, to: 129.8, after: null, again: null, before: { days: 14 } })
    expect(second.before!.units).toBeCloseTo(1, 6)
  })

  it('tells the stock, what came back, ratings and wish lists', async () => {
    const d = await read(drill)
    expect(d.stock).toEqual({ onHand: 36, daysLeft: 60, sellThrough: 18 / 54, value: 2160, uncosted: 0 })
    // 22 pieces left the shop, 1 and 4 came back.
    expect(d.after).toEqual({ sold: 22, returned: 5, soldBefore: 2, returnedBefore: 0, rating: 4.5, reviews: 2, newReviews: 1, newReviewsBefore: 0, wishlists: 3, wishlisted: 1, wishlistedBefore: 1 })
  })

  it('costs what the receipt or the supplier says, as on the order', async () => {
    const supplier = await insert(`INSERT INTO suppliers (name) VALUES ($1)`, [`pa-supplier-${tag}`])
    made.suppliers.push(supplier)
    const saw = await product('saw', { stock: 10 })
    await db.query(`INSERT INTO product_suppliers (product_id, supplier_id, unit_cost, currency, gst_inclusive, is_preferred, is_active) VALUES ($1, $2, 94.4, public.store_currency(), true, true, true)`, [saw, supplier])
    await dated(saw, 50)
    const id = await order([{ product: saw, qty: 2, total: 236 }], { days: 3 })
    const d = await read(saw)
    expect(d.profit!.now).toMatchObject({ profit: 40, costPerPiece: 80 })
    expect((await orderProfits.loadOrderProfit(id))!.totals!.profit).toBe(40)
    expect(d.price!.margin!.buying).toEqual([{ day: d.period.from, value: 80 }])
    expect(d.stock).toMatchObject({ onHand: 10, value: 800 })
    // Who may not see purchasing gets no supplier's price.
    expect((await read(saw, 30, { money: true, stock: false })).price!.margin!.buying).toEqual([])

    const bare = await product('bare', { stock: 4 })
    await order([{ product: bare, qty: 1, total: 118 }], { days: 3 })
    const b = await read(bare)
    expect(b.profit!.now).toMatchObject({ profit: null, margin: null, costPerPiece: null, lines: 1, costedLines: 0 })
    expect(b.stock).toMatchObject({ value: null, uncosted: 4 })
  })

  it('costs each piece what its own receipt says, and a replacement sent for nothing its goods', async () => {
    const stock = await import('@/lib/orders/inventory-deduct')
    for (const kind of ['serialized', 'perishable'] as const) {
      const p = await product(kind, { cost: 999, stock: 6 })
      await db.query(`UPDATE products SET ${kind} = true WHERE id = $1`, [p])
      for (const [i, cost] of [50, 70].entries()) {
        const grn = await insert(`INSERT INTO grns (grn_number) VALUES ($1)`, [`GRN-pa-${kind}-${tag}-${i}`])
        made.grns.push(grn)
        await db.query(`INSERT INTO grn_items (grn_id, product_id, quantity_received, unit_cost) VALUES ($1, $2, 3, $3)`, [grn, p, cost])
        const batch = await insert(`INSERT INTO product_batches (product_id, lot_number, expiry_date, quantity, quantity_remaining, grn_id) VALUES ($1, $2, $3, 3, 3, $4)`, [p, `L${i}`, `203${i}-01-01`, grn])
        for (const serial of kind === 'serialized' ? [1, 2, 3].map(n => `${kind}-${tag}-${i}-${n}`) : [null]) {
          if (serial) await db.query(`INSERT INTO product_serials (product_id, batch_id, grn_id, serial_number, received_at) VALUES ($1, $2, $3, $4, ${noon(20 - i)})`, [p, batch, grn, serial])
          await db.query(
            `INSERT INTO inventory_transactions (product_id, transaction_type, quantity_change, quantity_after, reference_type, reference_id, batch_id, lot_number, expiry_date, serial_number)
             VALUES ($1, 'purchase', $2, $2, 'grn', $3, $4, $5, $6, $7)`,
            [p, serial ? 1 : 3, grn, batch, `L${i}`, `203${i}-01-01`, serial]
          )
        }
      }
      const id = await order([{ product: p, qty: 4, total: 472 }], { days: 3 })
      await stock.deductOrderStock(id)
      const own = (await orderProfits.loadOrderProfit(id))!
      expect([kind, own.basis, own.lines[0].parts.map(x => [x.pieces, x.unitCost])]).toEqual([kind, 'receipt', [[3, 50], [1, 70]]])
      const d = (await read(p)).profit!.now
      expect([d.profit, d.costPerPiece! * 4]).toEqual([own.totals!.profit, own.totals!.cost])
      expect(own.totals!.cost).toBe(220)
    }
    const p = await product('again', { cost: 60 })
    const first = await order([{ product: p, qty: 1, total: 118 }], { days: 6 })
    const again = await order([{ product: p, qty: 1, total: 0 }], { days: 4 })
    await db.query(`UPDATE orders SET original_order_id = $2 WHERE id = $1`, [again, first])
    const d = await read(p)
    expect(d.totals).toMatchObject({ orders: 1, quantitySold: 1, revenue: 118 })
    expect(d.profit!.now).toMatchObject({ profit: -20, costPerPiece: 60, lines: 1 })
  })

  it('splits variants, follows the best seller, and the one that is picked', async () => {
    const p = await product('levels', { variants: true })
    const variant = async (name: string, price: number, cost: number) =>
      insert(`INSERT INTO product_variants (product_id, sku, variant_name, price, price_ex_gst, cost_price, inventory_quantity, is_active, created_at) VALUES ($1, $2, $3, $4, $5, $6, 5, true, ${noon(50)})`, [p, `pa-${name}-${tag}`, name, price, price / 1.18, cost])
    const red = await variant('Red', 118, 50)
    const blue = await variant('Blue', 236, 150)
    await dated(p, 50)
    await db.query(`UPDATE product_variants SET price = 295, price_ex_gst = 250 WHERE id = $1`, [blue])
    await dated(p, 10)
    await order([{ product: p, variant: red, qty: 4, total: 472 }, { product: p, variant: blue, qty: 1, total: 236 }], { days: 12 })
    await order([{ product: p, variant: blue, qty: 1, total: 295 }], { days: 7 })
    const d = await read(p)
    expect(d.variantBreakdown).toEqual([
      { key: blue, variantName: 'Blue', orders: 2, quantity: 2, revenue: 531, share: 531 / 1003, profit: 150, priceNow: 295 },
      { key: red, variantName: 'Red', orders: 1, quantity: 4, revenue: 472, share: 472 / 1003, profit: 200, priceNow: 118 },
    ])
    expect(d.price!.items).toEqual([{ key: blue, name: 'Blue' }, { key: red, name: 'Red' }])
    expect([d.price!.item, d.price!.effects.length]).toEqual([red, 0])
    expect(d.stock!.onHand).toBe(10)
    const b = await read(p, 30, all, blue)
    expect([b.price!.item, b.price!.figures.now, b.price!.effects.length]).toEqual([blue, 295, 1])
    // 7 days ago the price had stood for 10: what is after is cut at now.
    expect(b.price!.effects[0].after!.days).toBeLessThan(14)
    expect(b.price!.bars.reduce((s, x) => s + x.units, 0)).toBe(2)
  })

  it('gives profit and stock only to who may see them, through the route too', async () => {
    const d = await read(drill, 30, { money: false, stock: false })
    expect([d.profit, d.stock, d.price!.margin]).toEqual([null, null, null])
    expect(d.price!.effects.every(e => e.before!.profit === null && !e.after?.profit)).toBe(true)
    expect(d.variantBreakdown[0].profit).toBeNull()
    expect(d.totals.revenue).toBe(2250.2)

    const route = await import('@admin/app/api/(admin)/admin/products/[id]/analytics/route')
    const auth = await import('@/lib/auth/auth-sessions')
    const get = async (scopes: string[]) => {
      const { sid } = await makeAdminSession(auth, FIXTURES.adminId, scopes, 'manager')
      const res = await route.GET(await apiRequest('GET', `http://localhost/api/admin/products/${drill}/analytics?days=30`, { sid }), { params: Promise.resolve({ id: drill }) })
      return { status: res.status, body: (await res.json()) as ProductAnalytics }
    }
    expect((await get(['orders:read'])).status).toBe(403)
    const plain = (await get(['products:read'])).body
    expect([plain.profit, plain.stock, plain.price!.margin]).toEqual([null, null, null])
    const full = (await get(['products:read', 'financial:read', 'inventory:read'])).body
    expect([full.profit!.now.profit, full.stock!.onHand]).toEqual([682.95, 36])
  })
})
