// @vitest-environment node
//
// DB-backed (jeffi_test): the products export prices a product with options on them and counts their stock, as the
// list does, and leaves a cost nobody typed (0) empty; the list's cost column reads the same. Runs in a rolled-back transaction.
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { columnValuesQuery, exportQuery, normalizeQuery, type FilterEntity } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('products export prices (real DB)', () => {
  let c: PoolClient
  const tag = uniqueSuffix()
  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
  })
  afterEach(async () => {
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('takes the lowest active option for price and cost, and leaves an untyped cost empty', async () => {
    const product = async (name: string, price: number, cost: number, options: boolean) =>
      (await sql(`INSERT INTO products (name, slug, sku, base_price, cost_price, has_variants) VALUES ($1, $1, $1, $2, $3, $4) RETURNING id`, [`${name}-${tag}`, price, cost, options]))[0].id as string
    const mug = await product('export-mug', 0, 0, true)
    for (const [sku, price, cost, active] of [['red', 120, 0, true], ['blue', 100, 60, true], ['old', 50, 20, false]] as const)
      await sql(`INSERT INTO product_variants (product_id, sku, variant_name, price, cost_price, is_active) VALUES ($1, $2, $2, $3, $4, $5)`, [mug, `${sku}-${tag}`, price, cost, active])
    const pen = await product('export-pen', 250, 0, false)
    const cup = await product('export-cup', 80, 45, false)

    const { PRODUCTS_ENTITY } = await import('@/lib/filters/entities/products')
    const q = exportQuery(PRODUCTS_ENTITY, normalizeQuery(PRODUCTS_ENTITY, new URLSearchParams()), { limit: 10, ids: [mug, pen, cup] })!
    const rows = await sql(q.sql, q.params)
    const cells = Object.fromEntries(rows.map(r => [String(r.name).replace(`-${tag}`, ''), [r.price == null ? null : Number(r.price), r.cost == null ? null : Number(r.cost)]]))
    expect(cells).toEqual({ 'export-mug': [100, 60], 'export-pen': [250, null], 'export-cup': [80, 45] })
  })

  it('shows the cost of the export in the list column too, and the margin of the price that cost belongs to', async () => {
    const product = async (name: string, price: number, cost: number, options: boolean) =>
      (await sql(`INSERT INTO products (name, slug, sku, base_price, cost_price, has_variants, gst_percentage) VALUES ($1, $1, $1, $2, $3, $4, 0) RETURNING id`, [`${name}-${tag}`, price, cost, options]))[0].id as string
    const chair = await product('cost-chair', 200, 0, false) // no cost typed
    const desk = await product('cost-desk', 200, 150, false)
    const lamp = await product('cost-lamp', 0, 0, true)
    // The lowest typed cost of an active option is large's (50); small is the cheapest, old is withdrawn, plain has none typed.
    for (const [sku, price, cost, active] of [['small', 100, 90, true], ['large', 500, 50, true], ['old', 40, 10, false], ['plain', 300, 0, true]] as const)
      await sql(`INSERT INTO product_variants (product_id, sku, variant_name, price, cost_price, is_active) VALUES ($1, $2, $2, $3, $4, $5)`, [lamp, `${sku}-${tag}`, price, cost, active])

    const { PRODUCTS_ENTITY } = await import('@/lib/filters/entities/products')
    const ids = [chair, desk, lamp]
    const named: Record<string, string> = { [chair]: 'chair', [desk]: 'desk', [lamp]: 'lamp' }
    const num = (v: unknown) => (v == null ? null : Number(v))
    const q = exportQuery(PRODUCTS_ENTITY, normalizeQuery(PRODUCTS_ENTITY, new URLSearchParams()), { limit: 10, ids })!
    const exported = Object.fromEntries((await sql(q.sql, q.params)).map(r => [String(r.name).replace(/^cost-/, '').replace(`-${tag}`, ''), num(r.cost)]))
    const l = columnValuesQuery(PRODUCTS_ENTITY, ['cost', 'margin'], ids, {}, scope => scope === 'products:write')!
    const listed = await sql(l.sql, l.params)
    expect(exported).toEqual({ chair: null, desk: 150, lamp: 50 })
    expect(Object.fromEntries(listed.map(r => [named[r.__id], num(r.c0)]))).toEqual(exported)
    expect(Object.fromEntries(listed.map(r => [named[r.__id], num(r.c1)]))).toEqual({ chair: null, desk: 25, lamp: 90 })
  })

  it("counts the stock of the active options and sub-options, not the product's own old figure", async () => {
    const product = async (name: string, stock: number, options: boolean) =>
      (await sql(`INSERT INTO products (name, slug, sku, base_price, inventory_quantity, has_variants) VALUES ($1, $1, $1, 10, $2, $3) RETURNING id`, [`${name}-${tag}`, stock, options]))[0].id as string
    const option = async (productId: string, sku: string, stock: number, active = true) =>
      (await sql(`INSERT INTO product_variants (product_id, sku, variant_name, price, inventory_quantity, is_active) VALUES ($1, $2, $2, 10, $3, $4) RETURNING id`, [productId, `${sku}-${tag}`, stock, active]))[0].id as string
    const beans = await product('export-beans', 10, true)
    await option(beans, '250g', 6)
    await option(beans, '1kg', 0)
    await option(beans, 'gone', 5, false)
    const ground = await option(beans, 'ground', 7) // sold by its grinds: its own figure is old too
    for (const [sku, stock, active] of [['fine', 2, true], ['coarse', 3, true], ['withdrawn', 4, false]] as const)
      await sql(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, inventory_quantity, is_active) VALUES ($1, $2, $3, $3, 10, $4, $5)`, [beans, ground, `${sku}-${tag}`, stock, active])
    const rope = await product('export-rope', 12.5, false)

    const { PRODUCTS_ENTITY } = await import('@/lib/filters/entities/products')
    const { VALUATION_ENTITY } = await import('@/lib/filters/entities/inventory')
    const figures = async (entity: FilterEntity, name: string, column: string) => {
      const q = exportQuery(entity, normalizeQuery(entity, new URLSearchParams()), { limit: 10, ids: [beans, rope] })!
      return Object.fromEntries((await sql(q.sql, q.params)).map(r => [String(r[name]).replace(`-${tag}`, ''), Number(r[column])]))
    }
    expect(await figures(PRODUCTS_ENTITY, 'name', 'stock')).toEqual({ 'export-beans': 11, 'export-rope': 12.5 })
    expect(await figures(VALUATION_ENTITY as unknown as FilterEntity, 'product', 'units')).toEqual({ 'export-beans': 11, 'export-rope': 12.5 })
  })
})
