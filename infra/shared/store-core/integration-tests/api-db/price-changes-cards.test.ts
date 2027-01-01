// @vitest-environment node
//
// DB-backed (jeffi_test): what the analytics cards call a price change. The versions are written by hand into March 2016,
// a month no other test writes in, and every card asks for the test's own products; the last test saves through the triggers.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const MONTH = { from: '2016-03-01', to: '2016-03-31' }
const SHOP = { role: 'manager', scopes: ['products:read'] }
const BUYER = { role: 'manager', scopes: ['inventory:read'] }

describe.skipIf(!API_DB_ENABLED)('price changes on the analytics cards (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let run: typeof import('@/lib/dashboards/run')
  const tag = uniqueSuffix()
  const made = { products: [] as string[], suppliers: [] as string[], orders: [] as string[], brands: [] as string[] }
  let mug = ''
  let cup = ''
  let save = 0

  const id = async (sql: string, args: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, args))!.id
  const product = async (name: string, draft = false) => {
    const p = await id(`INSERT INTO products (sku, name, slug, base_price, cost_price, is_draft) VALUES ($1, $1, $1, 100, 60, $2)`, [`pc-${name}-${tag}`, draft])
    made.products.push(p)
    return p
  }
  type Version = [day: string, value: number | null, more?: { change?: number | null; currency?: string; source?: string; variant?: string }]
  const write = async (p: string, kind: string, scope: string, rows: Version[]) => {
    for (const [day, value, m = {}] of rows)
      await db.query(
        `INSERT INTO price_versions (product_id, variant_id, kind, scope, scope_name, value, currency, actor, source, change_id, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'price-test', $8, $9, $10::timestamptz + make_interval(secs => $11))`,
        [p, m.variant ?? null, kind, scope, scope ? `of ${scope.slice(0, 2)}` : null, value, m.currency ?? null, m.source ?? null, m.change === undefined ? ++save : m.change, `${day}T10:00:00Z`, ++save]
      )
  }
  const card = (caller: typeof SHOP, measures: string[], more: Record<string, unknown> = {}) =>
    run.runWidgetQuery({ series: measures.map((measure) => ({ measure })), filters: [{ dim: 'product', op: 'is', values: [mug, cup] }], ...MONTH, ...more }, caller)
  const totals = async (...a: Parameters<typeof card>) => (await card(...a)).series.map((s) => (s.total == null ? null : Math.round(s.total * 10000) / 10000))
  const by = async (...a: Parameters<typeof card>) => {
    const r = await card(...a)
    return Object.fromEntries(r.labels.map((l, i) => [r.names?.[l] ?? l, r.series[0].values[i]]))
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    run = await import('@/lib/dashboards/run')
    mug = await product('mug')
    cup = await product('cup')
    const draft = await product('draft', true)
    const red = await id(`INSERT INTO product_variants (product_id, sku, variant_name, price) VALUES ($1, $2, 'Red', 50)`, [cup, `pc-red-${tag}`])
    for (const n of ['one', 'two']) made.suppliers.push(await id(`INSERT INTO suppliers (name) VALUES ($1)`, [`pc-${n}-${tag}`]))
    const [one, two] = made.suppliers
    const brand = await id(`INSERT INTO brands (name, slug) VALUES ($1, $1)`, [`pc-brand-${tag}`])
    made.brands.push(brand)
    await db.query(`UPDATE products SET brand_id = $2 WHERE id = $1`, [mug, brand])

    // +20 %, -10 %, taken away, back. The first of them lies before the month.
    await write(mug, 'selling', '', [['2016-02-20', 100, { source: 'history', change: null }], ['2016-03-05', 120, { source: 'history', change: null }], ['2016-03-10', 108], ['2016-03-12', null], ['2016-03-15', 130]])
    await write(mug, 'mrp', '', [['2016-03-02', 150]])
    await write(mug, 'discount', '', [['2016-03-02', 10], ['2016-03-06', 25], ['2016-03-07', null]])
    // A save that wrote twice counts by its last word (+20 %); one that put the price back is none.
    await write(cup, 'selling', '', [['2016-03-03', 50, { variant: red }], ['2016-03-08', 55, { variant: red, change: 7 }], ['2016-03-08', 60, { variant: red, change: 7 }]])
    await write(cup, 'selling', '', [['2016-03-20', 65, { variant: red, change: 8 }], ['2016-03-20', 60, { variant: red, change: 8 }]])
    await write(draft, 'selling', '', [['2016-03-02', 1], ['2016-03-03', 11], ['2016-03-04', 118]])
    // What the store pays: +10 %, +20 %, -50 %, another currency, and a supplier with one price only.
    await write(mug, 'cost', '', [['2016-03-02', 60], ['2016-03-09', 66]])
    await write(mug, 'supplier_cost', one, [['2016-03-02', 50], ['2016-03-09', 60], ['2016-03-11', 30], ['2016-03-14', 1, { currency: 'USD' }]])
    await write(cup, 'supplier_cost', two, [['2016-03-02', 40]])
    await write(mug, 'supplier_discount', one, [['2016-03-02', 10], ['2016-03-09', 5]])
  })

  afterAll(async () => {
    for (const o of made.orders) await db.query(`DELETE FROM orders WHERE id = $1`, [o])
    for (const p of made.products) await db.query(`DELETE FROM products WHERE id = $1`, [p])
    for (const s of made.suppliers) await db.query(`DELETE FROM suppliers WHERE id = $1`, [s])
    for (const b of made.brands) await db.query(`DELETE FROM brands WHERE id = $1`, [b])
    await endPool()
  })

  it('counts raised, lowered and ended prices, and no first price, no price put back and no draft', async () => {
    const all = ['count', 'raised', 'lowered', 'avg_change', 'products'].map((m) => `price_changes.${m}`)
    // Mug: 4 of the selling price and 2 of the discount; cup: 1. The average of +20, -10 and +20 %.
    expect(await totals(SHOP, all)).toEqual([7, 2, 1, 0.1, 2])
    expect(await by(SHOP, ['price_changes.count'], { dim: 'price_direction' })).toEqual({ raised: 2, lowered: 1, ended: 1, back: 1, discount_up: 1, discount_down: 1 })
    expect(await by(SHOP, ['price_changes.count'], { dim: 'price_kind' })).toEqual({ selling: 5, discount: 2 })
    expect(await totals(SHOP, all, { filters: [{ dim: 'product', op: 'is', values: [made.products[2]] }] })).toEqual([0, 0, 0, null, 0])
  })

  it('tells them apart by product, brand, person and day', async () => {
    expect(await by(SHOP, ['price_changes.count'], { dim: 'product' })).toEqual({ [`pc-mug-${tag}`]: 6, [`pc-cup-${tag}`]: 1 })
    expect(await by(SHOP, ['price_changes.count'], { dim: 'brand' })).toEqual({ [`pc-brand-${tag}`]: 6, 'No brand': 1 })
    expect(await by(SHOP, ['price_changes.count'], { dim: 'category' })).toEqual({ Uncategorised: 7 })
    expect(await by(SHOP, ['price_changes.count'], { dim: 'changed_by' })).toEqual({ 'price-test': 7 })
    const days = await card(SHOP, ['price_changes.raised', 'price_changes.lowered'], { grain: 'day' })
    const on = (i: number) => days.labels.filter((_, d) => days.series[i].values[d])
    expect([on(0), on(1)]).toEqual([['2016-03-05', '2016-03-08'], ['2016-03-10']])
  })

  it('keeps what the store pays apart, by supplier', async () => {
    const all = ['count', 'raised', 'lowered', 'avg_rise', 'products'].map((m) => `cost_changes.${m}`)
    expect(await totals(BUYER, all)).toEqual([5, 2, 1, 0.15, 1])
    expect(await by(BUYER, ['cost_changes.count'], { dim: 'price_direction' })).toEqual({ raised: 2, lowered: 1, currency: 1, discount_down: 1 })
    expect(await by(BUYER, ['cost_changes.raised'], { dim: 'supplier' })).toEqual({ 'No supplier': 1, [`of ${made.suppliers[0].slice(0, 2)}`]: 1 })
  })

  it('never answers staff without purchasing about buying prices', async () => {
    await expect(card(SHOP, ['cost_changes.raised'])).rejects.toMatchObject({ code: 'forbidden' })
    await expect(card(SHOP, ['price_changes.count'], { dim: 'supplier' })).rejects.toMatchObject({ code: 'bad_request' })
    await expect(card(SHOP, ['price_changes.count'], { dim: 'cost_kind' })).rejects.toMatchObject({ code: 'bad_request' })
    const asked = { filters: [{ dim: 'product', op: 'is', values: [mug, cup] }, { dim: 'price_kind', op: 'is', values: ['cost', 'supplier_cost', 'supplier_discount'] }] }
    expect(await totals(SHOP, ['price_changes.count'], asked)).toEqual([0])
  })

  it('counts a save as the product page does', async () => {
    const pot = await product('pot')
    await db.query(`UPDATE products SET base_price = 125, cost_price = 75 WHERE id = $1`, [pot])
    await db.query(`UPDATE products SET base_price = 100, inventory_quantity = 4 WHERE id = $1`, [pot])
    const both = { role: 'manager', scopes: ['products:read', 'inventory:read'] }
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
    const now = { from: day(-1), to: day(1), filters: [{ dim: 'product', op: 'is', values: [pot] }] }
    const counted = await totals(both, ['price_changes.count', 'cost_changes.count', 'price_changes.avg_change', 'cost_changes.avg_rise'], now)
    expect(counted).toEqual([2, 1, 0.025, 0.25])
    const { getPriceVersions } = await import('@/lib/catalog/price-versions')
    const page = (await getPriceVersions(pot, { suppliers: true }))!
    expect(page.items.reduce((n, i) => n + i.changes, 0)).toBe(counted[0]! + counted[1]!)
  })

  it('gives the price, the profit of one piece and the share given away, packs by what is in them', async () => {
    const order = await id(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, discount_amount, total_amount, created_at)
       VALUES ($1, 'delivered', 'paid', 'online', 1000, 200, 800, '2016-03-10T10:00:00Z')`,
      [`PC-${tag}`]
    )
    made.orders.push(order)
    // One box of ten and two single ones: 1,200 for 12 pieces that cost 60 each.
    for (const [qty, price, factor] of [[1, 900, 10], [2, 300, null]])
      await db.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, taxable_amount, sold_unit_factor, base_quantity) VALUES ($1, $2, 'x', $3, $4, $4, $4, $5, $6)`,
        [order, mug, qty, price, factor, factor ? Number(qty) * factor : null]
      )
    const seller = { role: 'manager', scopes: ['orders:read', 'financial:read'] }
    expect(await totals(seller, ['lines.pieces', 'lines.piece_price', 'lines.products_sold', 'lines.piece_profit', 'lines.units'])).toEqual([12, 100, 1, 40, 3])
    expect(await totals(seller, ['orders.discount_share'], { filters: [] })).toEqual([0.2])
    await expect(card({ role: 'manager', scopes: ['orders:read'] }, ['lines.piece_profit'])).rejects.toMatchObject({ code: 'forbidden' })
  })
})
