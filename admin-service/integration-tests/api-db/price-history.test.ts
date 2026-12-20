// @vitest-environment node
//
// DB-backed (jeffi_test): product_price_history holds the stored price, the one the cart charges, and
// 2026-12-20_price_history_charged_price.sql corrects the rows recorded as MRP less discount_pct.
// Every case runs in a rolled-back transaction.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'

const MIGRATION = fs
  .readFileSync(path.resolve(__dirname, '../../database/migrations/2026-12-20_price_history_charged_price.sql'), 'utf8')
  .replace(/^(BEGIN|COMMIT);$/gm, '')

describe.skipIf(!API_DB_ENABLED)('price history records the charged price (real DB)', () => {
  let db: typeof import('@/lib/shared/db')

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })
  afterAll(async () => {
    await endPool()
  })

  const rolledBack = async (run: (c: PoolClient) => Promise<void>) => {
    const client = await db.getClient()
    try {
      await client.query('BEGIN')
      await run(client)
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  }

  // MRP 200 less 10% is 180; the stored price is 185.50.
  const product = async (c: PoolClient, hasVariants = false): Promise<string> => {
    const tag = uniqueSuffix()
    const r = await c.query(
      `INSERT INTO products (sku, name, slug, base_price, price_ex_gst, mrp, mrp_ex_gst, discount_pct, gst_percentage, has_variants, is_active)
       VALUES ($1, $1, $1, 185.50, 157.20, 200, 169.49, 10, 18, $2, true) RETURNING id`,
      [`ph-${tag}`, hasVariants]
    )
    return r.rows[0].id
  }
  const variant = async (c: PoolClient, productId: string, price: number): Promise<string> => {
    const r = await c.query(
      `INSERT INTO product_variants (product_id, sku, variant_name, price, price_ex_gst, mrp, mrp_ex_gst, is_active)
       VALUES ($1, $2, $2, $3, round($3 / 1.18, 2), 200, 169.49, true) RETURNING id`,
      [productId, `phv-${uniqueSuffix()}`, price]
    )
    return r.rows[0].id
  }
  const rows = async (c: PoolClient, productId: string, variantId: string | null = null) =>
    (
      await c.query(
        `SELECT price::float8, price_ex_gst::float8 AS ex, recorded_at FROM product_price_history
         WHERE product_id = $1 AND variant_id IS NOT DISTINCT FROM $2 ORDER BY recorded_at`,
        [productId, variantId]
      )
    ).rows as { price: number; ex: number; recorded_at: Date }[]

  it('a product with a discount records its stored price, GST in and out', () =>
    rolledBack(async c => {
      const id = await product(c)
      expect((await rows(c, id)).map(r => [r.price, r.ex])).toEqual([[185.5, 157.2]])
    }))

  it('a price change adds a row; a new MRP or discount alone does not', () =>
    rolledBack(async c => {
      const id = await product(c)
      await c.query('UPDATE products SET mrp = 250, mrp_ex_gst = 211.86, discount_pct = 20 WHERE id = $1', [id])
      expect(await rows(c, id)).toHaveLength(1)
      await c.query('UPDATE products SET base_price = 170, price_ex_gst = 144.07 WHERE id = $1', [id])
      expect((await rows(c, id)).map(r => r.price)).toEqual([185.5, 170])
    }))

  it('variants record their own stored price, and the product the lowest of them', () =>
    rolledBack(async c => {
      const id = await product(c, true)
      const a = await variant(c, id, 190.25)
      const b = await variant(c, id, 183.75)
      expect((await rows(c, id, a)).map(r => r.price)).toEqual([190.25])
      expect((await rows(c, id, b)).map(r => r.price)).toEqual([183.75])
      expect((await rows(c, id)).at(-1)?.price).toBe(183.75)
    }))

  it('the migration corrects wrong rows, keeps their date and right rows, and changes nothing on a second run', () =>
    rolledBack(async c => {
      const wrong = await product(c)
      const right = await product(c)
      await c.query(`UPDATE product_price_history SET price = 180, price_ex_gst = 152.54, recorded_at = now() - interval '2 days' WHERE product_id = $1`, [wrong])
      await c.query(`INSERT INTO product_price_history (product_id, price, recorded_at) VALUES ($1, 176, now() - interval '3 days')`, [wrong])
      await c.query(`UPDATE product_price_history SET recorded_at = now() - interval '2 days' WHERE product_id = $1`, [right])
      await c.query(`INSERT INTO product_price_history (product_id, price, recorded_at) VALUES ($1, 199, now() - interval '3 days')`, [right])
      const [, since] = (await rows(c, wrong)).map(r => r.recorded_at)

      await c.query(MIGRATION)
      const fixed = await rows(c, wrong)
      expect(fixed).toEqual([{ price: 185.5, ex: 157.2, recorded_at: since }])
      expect((await rows(c, right)).map(r => r.price)).toEqual([199, 185.5])
      const prior = await c.query('SELECT public.product_prior_price($1) AS p', [wrong])
      expect(prior.rows[0].p.price).toBe(185.5)

      await c.query('DROP TABLE price_history_before, price_history_fixed')
      await c.query(MIGRATION)
      expect(await rows(c, wrong)).toEqual(fixed)
    }))
})
