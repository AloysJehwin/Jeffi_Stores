// @vitest-environment node
//
// DB-backed (jeffi_test): a cost price is the cost of one piece, so the cost of a line sold in packs counts its pieces,
// the same in every report. One paid order of March 2019, a month no other test sells in, and one box of it back.
// Below it: goods sold at the counter, and goods bought on a purchase order, which come off the profit once.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const DAY = '2019-03-10T10:00:00Z'
const MONTH = { from: '2019-03-01', to: '2019-03-31' }
const APRIL = { from: '2019-04-01', to: '2019-04-30' }

describe.skipIf(!API_DB_ENABLED)('cost of goods sold in packs (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  let product = ''
  let order = ''

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const id = async (sql: string, args: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, args))!.id
    product = await id(`INSERT INTO products (name, slug, sku, base_price, cost_price) VALUES ($1, $1, $1, 20, 10)`, [`cost-${tag}`])
    await db.query(`INSERT INTO product_units (product_id, unit, factor) VALUES ($1, 'box', 10)`, [product])
    order = await id(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, gclid, created_at)
       VALUES ($1, 'delivered', 'paid', 'online', 1000, 1000, 'click', $2)`,
      [`COST-${tag}`, DAY]
    )
    // 30 pieces in three boxes, 2 single ones, 10 in a box whose size the line doesn't keep, 8 in two packs of four.
    const lines: [number, string | null, number | null, number | null][] = [[3, 'box', 10, null], [2, null, null, null], [1, 'box', null, null], [2, 'pack', 4, 8]]
    for (const [qty, unit, factor, pieces] of lines)
      await db.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, sold_unit, sold_unit_factor, base_quantity)
         VALUES ($1, $2, 'x', $3, 250, 250, $4, $5, $6)`,
        [order, product, qty, unit, factor, pieces]
      )
    // One box comes back in April.
    for (const [type, change, at] of [['sale', -50, DAY], ['return', 10, '2019-04-05T10:00:00Z']])
      await db.query(
        `INSERT INTO inventory_transactions (id, product_id, transaction_type, quantity_change, quantity_after, reference_type, reference_id, created_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 0, 'order', $4, $5)`,
        [product, type, change, order, at]
      )
  })

  afterAll(async () => {
    await db.query(`DELETE FROM inventory_transactions WHERE reference_id = $1`, [order])
    await db.query(`DELETE FROM orders WHERE id = $1`, [order])
    await db.query(`DELETE FROM products WHERE id = $1`, [product])
  })

  it('is ten rupees for each of the 50 pieces on the finance overview, and a returned box takes its 100 off', async () => {
    const { periodTotals } = await import('@/lib/finance/overview')
    expect(await periodTotals(MONTH, false)).toMatchObject({ revenue: 1000, cogs: 500, gross_profit: 500 })
    expect((await periodTotals(APRIL, false)).cogs).toBe(-100)
  })

  it('is the same in the profit and loss statement', async () => {
    const { getPLReport } = await import('@/lib/payments/financial')
    expect((await getPLReport(MONTH.from, MONTH.to)).totals).toMatchObject({ revenue: 1000, cogs: 500, gross_profit: 500 })
  })

  it('is the same on the dashboard, which tells goods that run out by their pieces', async () => {
    const { getDashboardInsights } = await import('@/lib/shared/dashboard-insights')
    const insights = (startExpr: string, prevStartExpr: string, prevEndExpr: string) =>
      getDashboardInsights({ startExpr, prevStartExpr, prevEndExpr }, { revenue: 0, revenuePrev: 1000 })
    expect((await insights('NOW()', `TIMESTAMPTZ '${MONTH.from}'`, `TIMESTAMPTZ '${APRIL.from}'`)).money.grossPrev).toBe(500)

    // Three boxes since yesterday: 60 pieces last four days.
    const now = (await db.queryOne<{ id: string }>(`INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount) VALUES ($1, 'confirmed', 'paid', 600, 600) RETURNING id`, [`COST-${tag}-now`]))!.id
    await db.query(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, sold_unit, sold_unit_factor) VALUES ($1, $2, 'x', 3, 200, 600, 'box', 10)`, [now, product])
    const soon = async (stock: number) => {
      await db.query(`UPDATE products SET inventory_quantity = $2 WHERE id = $1`, [product, stock])
      return (await insights(`NOW() - INTERVAL '1 day'`, `NOW() - INTERVAL '2 days'`, `NOW() - INTERVAL '1 day'`)).attention.restockSoon
    }
    const others = await soon(0)
    expect((await soon(60)) - others).toBe(1)
    expect((await soon(600)) - others).toBe(0)
    await db.query(`DELETE FROM orders WHERE id = $1`, [now])
  })

  it('is the same in the product reports', async () => {
    const { SOLD_LINES } = await import('@/lib/overviews/catalog')
    const row = await db.queryOne<{ cost: string }>(`WITH ${SOLD_LINES} SELECT SUM(cost) AS cost FROM sold WHERE cur AND product_id = $5`, [MONTH.from, MONTH.to, '2019-02-01', '2019-02-28', product])
    expect(Number(row!.cost)).toBe(500)
  })

  it('is the same on the analytics cards', async () => {
    const { runWidgetQuery } = await import('@/lib/dashboards/run')
    const card = { series: [{ measure: 'lines.cost' }], dim: 'product', ...MONTH }
    expect((await runWidgetQuery(card, { role: 'manager', scopes: ['orders:read', 'financial:read'] })).series[0].values).toEqual([500])
  })

  it('is the same for the ads that brought the order, and in the assistant\'s summary', async () => {
    const { googleAdsOrderStats } = await import('@/lib/google-ads/attribution')
    expect(await googleAdsOrderStats(MONTH, 'UTC')).toMatchObject({ orders: 1, cogs: 500 })
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    const summary = OPERATIONS_TOOLS.find(t => t.name === 'get_pl_summary')!
    expect(await summary.handler({ month: '2019-03' })).toMatchObject({ revenue: 1000, cogs: 500 })
  })
})

describe.skipIf(!API_DB_ENABLED)('what goods and bills take off the profit (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  const made: Record<string, string[]> = { orders: [], cash_sales: [], expenses: [], purchase_orders: [], products: [] }

  const row = async (table: string, sql: string, args: unknown[]) => {
    const id = (await db.queryOne<{ id: string }>(`INSERT INTO ${table} ${sql} RETURNING id`, args))!.id
    made[table]?.push(id)
    return id
  }
  const product = (cost: number) =>
    row('products', `(name, slug, sku, base_price, cost_price) VALUES ($1, $1, $1, 1500, $2)`, [`profit-${tag}-${made.products.length}`, cost])
  const bill = (paid: number, day: string, { po = null as string | null, payout = null as string | null } = {}) =>
    row('expenses', `(expense_number, supplier_name, amount, total_amount, expense_date, po_id, status) VALUES ($1, 'Supplier', $2, $2, $3, $4, 'paid')`, [`P-${tag}-${made.expenses.length}`, paid, day, po]).then(id =>
      db.query(`INSERT INTO expense_payments (expense_id, amount, payment_date, payment_method, payout_status) VALUES ($1, $2, $3, 'bank_transfer', $4)`, [id, paid, day, payout])
    )
  type Line = { product?: string; variant?: string; qty: number; unit?: string; cost?: number }
  const sell = async (at: string, total: number, lines: Line[]) => {
    const sale = await row('cash_sales', `(sale_number, subtotal, total_amount, created_at) VALUES ($1, $2, $2, $3)`, [`P-${tag}-${made.cash_sales.length}`, total, at])
    for (const l of lines)
      await db.query(
        `INSERT INTO cash_sale_items (sale_id, product_id, variant_id, product_name, quantity, unit_price, total_price, buy_unit, cost_amount) VALUES ($1, $2, $3, 'x', $4, 1, 1, $5, $6)`,
        [sale, l.product ?? null, l.variant ?? null, l.qty, l.unit ?? null, l.cost ?? null]
      )
    return sale
  }
  /** The month in the P&L, on the overview's cards and in its chart, and as the assistant tells it. */
  const month = async (m: string) => {
    const range = { from: `${m}-01`, to: `${m}-30` }
    const { getPLReport } = await import('@/lib/payments/financial')
    const { getFinanceOverview } = await import('@/lib/finance/overview')
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    const [pl, overview, told] = [
      (await getPLReport(range.from, range.to)).totals,
      await getFinanceOverview(range, { withGst: false }),
      (await OPERATIONS_TOOLS.find(t => t.name === 'get_pl_summary')!.handler({ month: m })) as Record<string, number>,
    ]
    const { revenue, cogs, gross_profit, operating_expenses, operating_profit } = pl
    expect(overview.current).toMatchObject({ revenue, cogs, gross_profit, orders: pl.order_count })
    expect(overview.by_channel.reduce((sum, c) => sum + c.count, 0)).toBe(pl.order_count)
    expect(overview.series!.reduce((sum, p) => sum + Number(p.cogs), 0)).toBe(cogs)
    expect(told).toMatchObject({ revenue, cogs, gross_profit, operating_expenses, operating_profit, order_count: pl.order_count })
    return { revenue, cogs, gross_profit, operating_expenses, operating_profit, sales: pl.order_count }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })
  afterAll(async () => {
    for (const [table, ids] of Object.entries(made)) await db.query(`DELETE FROM ${table} WHERE id = ANY($1::uuid[])`, [ids])
    await endPool()
  })

  it('takes goods bought for 1,00,000 off once: a tenth of them sold costs a tenth, the rent is the only running cost', async () => {
    const steel = await product(1000)
    const po = await row('purchase_orders', `(po_number) VALUES ($1)`, [`P-${tag}`])
    await bill(100000, '2019-06-05', { po })
    await bill(3000, '2019-06-20')
    const order = await row('orders', `(order_number, status, payment_status, subtotal, total_amount, created_at) VALUES ($1, 'delivered', 'paid', 15000, 15000, '2019-06-10T10:00:00Z')`, [`P-${tag}`])
    await db.query(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'x', 10, 1500, 15000)`, [order, steel])

    expect(await month('2019-06')).toEqual({ revenue: 15000, cogs: 10000, gross_profit: 5000, operating_expenses: 3000, operating_profit: 2000, sales: 1 })

    // The money still left the store.
    const june = { from: '2019-06-01', to: '2019-06-30' }
    const { getCashflowOverview } = await import('@/lib/finance/cashflow')
    const { getTransactionsOverview } = await import('@/lib/finance/transactions')
    const { getFinanceOverview } = await import('@/lib/finance/overview')
    expect((await getCashflowOverview(june)).current).toMatchObject({ cash_out: 103000 })
    expect((await getTransactionsOverview(june.from, june.to)).current).toMatchObject({ outflow: 103000 })
    expect((await getFinanceOverview(june, { withGst: false })).current).toMatchObject({ supplier_payments: 103000, outflow: 103000 })
  })

  it('counts no running cost for a payment the bank sent back', async () => {
    await bill(700, '2019-07-05', { payout: 'failed' })
    await bill(800, '2019-07-06', { payout: 'reversed' })
    await bill(900, '2019-07-07', { payout: 'processed' })
    expect(await month('2019-07')).toMatchObject({ operating_expenses: 900, operating_profit: -900 })
  })

  it('gives goods sold at the counter their cost, by the piece, and takes it back with a cancelled sale', async () => {
    const bolt = await product(10)
    await db.query(`INSERT INTO product_units (product_id, unit, factor, is_base) VALUES ($1, 'piece', 1, true), ($1, 'box', 12, false)`, [bolt])
    const long = (await db.queryOne<{ id: string }>(`INSERT INTO product_variants (product_id, sku, variant_name, cost_price) VALUES ($1, $2, 'Long', 25) RETURNING id`, [bolt, `profit-${tag}-long`]))!.id

    // Lines from before the cost was kept: a box of 12, 3 pieces, 2 of the variant with a cost of its own, and a charge without a product.
    await sell('2019-09-10T10:00:00Z', 900, [{ product: bolt, qty: 1, unit: 'box' }, { product: bolt, qty: 3 }, { product: bolt, variant: long, qty: 2, unit: 'unit' }, { qty: 1, unit: 'JOB' }])
    expect(await month('2019-09')).toMatchObject({ revenue: 900, cogs: 120 + 30 + 50, gross_profit: 700 })

    // A line that kept its cost keeps it when the cost price goes up; the older lines follow the product, as orders do.
    await sell('2019-09-11T10:00:00Z', 200, [{ product: bolt, qty: 1, unit: 'box', cost: 120 }])
    const cancelled = await sell('2019-09-12T10:00:00Z', 500, [{ product: bolt, qty: 4, unit: 'box', cost: 480 }])
    expect((await month('2019-09')).cogs).toBe(200 + 120 + 480)
    await db.query(`UPDATE cash_sales SET status = 'cancelled', payment_status = 'cancelled' WHERE id = $1`, [cancelled])
    await db.query(`UPDATE products SET cost_price = 20 WHERE id = $1`, [bolt])
    expect(await month('2019-09')).toMatchObject({ revenue: 1100, cogs: 240 + 60 + 50 + 120, gross_profit: 630 })
  })

  it('counts no sale for a free replacement, only the cost of its goods', async () => {
    const mug = await product(40)
    const order = async (total: number, replaces: string | null = null) => {
      const id = await row('orders', `(order_number, status, payment_status, subtotal, total_amount, original_order_id, created_at) VALUES ($1, 'delivered', 'paid', $2, $2, $3, '2018-06-10T10:00:00Z')`, [`P-${tag}-${made.orders.length}`, total, replaces])
      await db.query(`INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price) VALUES ($1, $2, 'x', 1, 100, 100)`, [id, mug])
      return id
    }
    const sold = await order(100)
    // One a coupon paid for is a sale, of nothing.
    await order(0)
    await order(0, sold)
    await sell('2018-06-11T10:00:00Z', 50, [{ product: mug, qty: 1, cost: 40 }])
    expect(await month('2018-06')).toMatchObject({ revenue: 150, cogs: 4 * 40, sales: 3 })

    // Transactions has the two that brought money in.
    const { getTransactionsOverview } = await import('@/lib/finance/transactions')
    expect((await getTransactionsOverview('2018-06-01', '2018-06-30')).current).toMatchObject({ inflow: 150, count: 2 })
  })
})
