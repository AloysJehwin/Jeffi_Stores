// @vitest-environment node
//
// DB-backed (jeffi_test): a cost price is the cost of one piece, so the cost of a line sold in packs counts its pieces,
// the same in every report. One paid order of March 2019, a month no other test sells in, and one box of it back.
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
    await endPool()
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
      getDashboardInsights({ startExpr, prevStartExpr, prevEndExpr, days: 2 } as any, { revenue: 0, revenuePrev: 1000 })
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
