// @vitest-environment node
//
// DB-backed (jeffi_test): product_price_history holds the stored price, the one the cart charges, and
// 2026-12-20_price_history_charged_price.sql corrects the rows recorded as MRP less discount_pct. A price of 0 is none.
// Every case runs in a rolled-back transaction, but for the admin's view, which reads through its own connection.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const migration = (file: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../database/migrations', file), 'utf8').replace(/^(BEGIN|COMMIT);$/gm, '')
const MIGRATION = migration('2026-12-20_price_history_charged_price.sql')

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

  const draft = async (c: Pick<PoolClient, 'query'>, hasVariants = false): Promise<string> => {
    const r = await c.query(
      `INSERT INTO products (sku, name, slug, base_price, price_ex_gst, gst_percentage, has_variants, is_active)
       VALUES ($1, $1, $1, 0, 0, 18, $2, false) RETURNING id`,
      [`ph-${uniqueSuffix()}`, hasVariants]
    )
    return r.rows[0].id
  }
  const publish = (c: Pick<PoolClient, 'query'>, id: string) =>
    c.query('UPDATE products SET base_price = 500, price_ex_gst = 423.73, is_active = true WHERE id = $1', [id])
  const recordZero = (c: Pick<PoolClient, 'query'>, id: string) =>
    c.query(`INSERT INTO product_price_history (product_id, price, recorded_at) VALUES ($1, 0, now() - interval '5 days')`, [id])
  // In one transaction now() is its start, before the row was recorded.
  const twoDaysAgo = (c: PoolClient, id: string) =>
    c.query(`UPDATE product_price_history SET recorded_at = now() - interval '2 days' WHERE product_id = $1 AND price > 0`, [id])
  const prior = async (c: PoolClient, id: string) => (await c.query('SELECT public.product_prior_price($1) AS p', [id])).rows[0].p

  it('a draft has no price yet: published at 500, 500 is its lowest of the last 30 days', () =>
    rolledBack(async c => {
      const id = await draft(c)
      expect(await rows(c, id)).toEqual([])
      expect(await prior(c, id)).toBeNull()
      await publish(c, id)
      await twoDaysAgo(c, id)
      const [published, ...more] = await rows(c, id)
      expect([published.price, more]).toEqual([500, []])
      const p = await prior(c, id)
      expect([p.price, new Date(p.since).getTime()]).toEqual([500, published.recorded_at.getTime()])
    }))

  it('a 0 recorded before counts for nothing, also once the price was cut', () =>
    rolledBack(async c => {
      const id = await draft(c)
      await publish(c, id)
      await twoDaysAgo(c, id)
      await recordZero(c, id)
      expect((await prior(c, id)).price).toBe(500)
      await c.query('UPDATE products SET base_price = 400, price_ex_gst = 338.98 WHERE id = $1', [id])
      expect((await prior(c, id)).price).toBe(500)
    }))

  it('an option without a price yet does not make the product free', () =>
    rolledBack(async c => {
      const id = await draft(c, true)
      const unpriced = await variant(c, id, 0)
      await variant(c, id, 100)
      expect(await rows(c, id, unpriced)).toEqual([])
      expect((await rows(c, id)).map(r => r.price)).toEqual([100])
    }))

  it('the migration records what a card says where only 0 was recorded, once', () =>
    rolledBack(async c => {
      const id = await draft(c, true)
      await variant(c, id, 0)
      await variant(c, id, 100)
      await c.query('DELETE FROM product_price_history WHERE product_id = $1 AND variant_id IS NULL', [id])
      await recordZero(c, id)
      const without0 = migration('2026-12-26_price_history_without_zero.sql')
      await c.query(without0)
      expect((await rows(c, id)).map(r => r.price)).toEqual([0, 100])
      await twoDaysAgo(c, id)
      expect((await prior(c, id)).price).toBe(100)
      await c.query(without0)
      expect(await rows(c, id)).toHaveLength(2)
    }))

  it("the admin's view of a product's prices starts with its first price", async () => {
    const { getPriceHistory } = await import('@/lib/catalog/price-history')
    const c = db as unknown as Pick<PoolClient, 'query'>
    const id = await draft(c)
    try {
      await recordZero(c, id)
      expect(await getPriceHistory(id)).toMatchObject({ levels: [], changes: [] })
      await publish(c, id)
      const seen = await getPriceHistory(id)
      expect([seen!.levels.map(l => [l.price, l.prior?.price]), seen!.changes.map(x => x.price)]).toEqual([[[500, 500]], [500]])
    } finally {
      await db.query('DELETE FROM products WHERE id = $1', [id])
    }
  })
})
