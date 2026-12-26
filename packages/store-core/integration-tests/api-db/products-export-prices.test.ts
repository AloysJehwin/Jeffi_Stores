// @vitest-environment node
//
// DB-backed (jeffi_test): the products export prices a product with options on them, as the list does, and leaves a
// cost nobody typed (0) empty. Runs in a rolled-back transaction.
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { exportQuery, normalizeQuery } from '@jeffi/list-filters'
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
})
