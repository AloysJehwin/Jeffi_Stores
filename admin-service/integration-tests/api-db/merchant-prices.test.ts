// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): Google's console names the price of what an offer sells, a box of ten; margins are of the
// same, and "Use suggested" saves the price of one piece where the feed takes it from.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@/lib/merchant/client', async original => ({ ...(await original<typeof import('@/lib/merchant/client')>()), GMC_PUSH_DISABLED: true }))

const tag = uniqueSuffix()
const actor = { adminId: null, email: 'owner@shop.test' } as any

describe.skipIf(!API_DB_ENABLED)("the Google console's prices are of what an offer sells (real DB)", () => {
  let db: typeof import('@/lib/shared/db')
  const ids: Record<string, string> = {}
  const sku = (name: string) => `GMC-${name}-${tag}`

  const id = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params))!.id
  // The prices are of one piece, with GST and without.
  const product = async (name: string, price: number, ex: number | null, cost: number | null, options = false) =>
    (ids[name] = await id(
      `INSERT INTO products (name, slug, sku, base_price, price_ex_gst, gst_percentage, cost_price, has_variants, is_active, stock_status) VALUES ($1::text, $2::text, $2::text, $3, $4, 18, $5, $6, true, 'In Stock')`,
      [name, sku(name), price, ex, cost, options]
    ))
  const option = async (of: string, name: string, price: number, ex: number | null) =>
    (ids[name] = await id(
      `INSERT INTO product_variants (product_id, variant_name, sku, price, price_ex_gst, is_active, stock_status) VALUES ($1, $2::text, $3, $4, $5, true, 'In Stock')`,
      [ids[of], name, sku(name), price, ex]
    ))
  const size = async (of: string, name: string, price: number | null, ex: number | null, stock = 'In Stock') =>
    (ids[name] = await id(
      `INSERT INTO product_sub_variants (product_id, variant_id, sub_variant_name, sku, price, price_ex_gst, is_active, stock_status) SELECT product_id, id, $2::text, $3, $4, $5, true, $6 FROM product_variants WHERE id = $1`,
      [ids[of], name, sku(name), price, ex, stock]
    ))
  const pack = (productName: string, unit: string, factor: number, optionName?: string) =>
    db.query(`INSERT INTO product_units (product_id, variant_id, unit, factor, dimension, is_base, min_qty, qty_step) VALUES ($1, $2, $3, $4, 'count', true, 1, 1)`, [
      ids[productName], optionName ? ids[optionName] : null, unit, factor,
    ])

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    await product('nails', 23.6, 20, 12) // only by the box of ten
    await pack('nails', 'box', 10)
    await product('socks', 999, 846.61, 10, true)
    await option('socks', 'red', 23.6, 20) // by the pair
    await pack('socks', 'pair', 2, 'red')
    await option('socks', 'grey', 118, null) // by the piece, its price without GST isn't known
    await product('shirt', 0, null, 30, true)
    await option('shirt', 'blue', 118, 100)
    await size('blue', 'small', 47.2, 40, 'Out of Stock')
    await size('blue', 'large', 59, 50)
    await option('shirt', 'green', 70.8, 60)
    await size('green', 'any', null, null) // costs what green does
    await product('drill', 1180, 1000, 700)
    // What Google has of them, and what it suggests.
    const insights: [string, number, number][] = [['nails', 236, 220], ['red', 47.2, 35], ['grey', 118, 106.2], ['blue', 59, 53.1], ['green', 70.8, 64.9], ['drill', 1180, 1062]]
    for (const [name, price, suggested] of insights)
      await db.query(`INSERT INTO gmc_price_insights (offer_id, title, price, suggested_price) VALUES ($1, $2, $3, $4)`, [sku(name), name, price, suggested])
  })

  afterAll(async () => {
    await db.query('DELETE FROM gmc_price_insights WHERE offer_id = ANY($1::text[])', [Object.keys(ids).map(sku)]).catch(() => {})
    const products = ['nails', 'socks', 'shirt', 'drill'].map(n => ids[n])
    for (const table of ['product_units', 'product_sub_variants', 'product_variants', 'product_price_history'])
      await db.query(`DELETE FROM ${table} WHERE product_id = ANY($1::uuid[])`, [products]).catch(() => {})
    await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [products]).catch(() => {})
    await endPool()
  })

  it('margins, now and at the price Google suggests', async () => {
    const { loadInsights } = await import('@/lib/merchant/console-data')
    const rows = (await loadInsights()).rows.filter(r => r.offerId.endsWith(tag))
    expect(Object.fromEntries(rows.map(r => [r.title, [r.marginNow, r.marginSuggested]]))).toEqual({
      nails: [80, 66.44], // 200.00 less ten at 12.00; 220 leaves 186.44
      red: [20, 9.66], // 40.00 less two at 10.00; 35 leaves 29.66
      grey: [90, 80], // 118 with 18% GST is 100.00
      blue: [20, 15], // the size in stock: 50.00 less 30.00
      green: [30, 25],
      drill: [300, 200],
    })
  })

  it('"Use suggested" saves the price of one piece, where the feed takes it from', async () => {
    const { runMerchantAction } = await import('@/lib/merchant/actions')
    const use = (name: string, price: number, preview = false, allowBelowCost = false) =>
      runMerchantAction({ action: 'product.price', offerId: sku(name), price, allowBelowCost }, actor, preview)

    expect(await use('nails', 220, true)).toMatchObject({
      ok: true,
      summary: 'Changed the price of "nails" from 236.00 to 220.00 (10 at 22.00 each)',
      before: { price: 236, priceExGst: 200, marginPerUnit: 80, pieces: 10, pricePerPiece: 23.6 },
      after: { price: 220, priceExGst: 186.4, marginPerUnit: 66.44, pieces: 10, pricePerPiece: 22 },
    })
    // The limits are of the box as well: half its price, and ten pieces' cost.
    expect((await use('nails', 100, true)).problems[0]).toMatch(/more than a 50% change/)
    expect((await use('nails', 130, true)).problems).toEqual(['That price is below your cost (120.00 ex GST).'])
    // By the piece as before.
    expect(await use('drill', 1062, true)).toMatchObject({
      ok: true, summary: 'Changed the price of "drill" from 1180.00 to 1062.00', before: { price: 1180, priceExGst: 1000, marginPerUnit: 300 }, after: { price: 1062, priceExGst: 900, marginPerUnit: 200 },
    })

    for (const [name, price] of [['nails', 220], ['red', 35], ['grey', 106.2], ['blue', 53.1], ['green', 64.9], ['drill', 1062]] as const) expect(await use(name, price)).toMatchObject({ ok: true, problems: [] })
    const priced = async (table: string, column: string) =>
      Object.fromEntries((await db.queryMany<any>(`SELECT sku, ${column}::float AS price, price_ex_gst::float AS ex FROM ${table} WHERE sku LIKE '%' || $1`, [tag])).map(r => [r.sku.split('-')[1], [r.price, r.ex]]))
    expect(await priced('products', 'base_price')).toEqual({ nails: [22, 18.64], socks: [999, 846.61], shirt: [0, null], drill: [1062, 900] })
    // The blue one keeps its own price: the size in stock is what is sold.
    expect(await priced('product_variants', 'price')).toEqual({ red: [17.5, 14.83], grey: [106.2, null], blue: [118, 100], green: [64.9, 55] })
    expect(await priced('product_sub_variants', 'price')).toEqual({ small: [47.2, 40], large: [53.1, 45], any: [null, null] })
  })
})
