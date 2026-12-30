// @vitest-environment node
//
// DB-backed (jeffi_test): outside India the price_as_entered triggers keep the price the owner typed (rate 0, ex-GST
// equal to the entered price); an Indian store is untouched. Each case first runs
// 2026-12-24_price_as_entered_abroad.sql, so a jeffi_test loaded before it has the triggers too, and rolls back.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../database/migrations/2026-12-24_price_as_entered_abroad.sql'), 'utf8')

describe.skipIf(!API_DB_ENABLED)('prices as entered outside India (real DB)', () => {
  let db: typeof import('@/lib/shared/db')

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })
  afterAll(async () => {
    await endPool()
  })

  const setCountry = (c: PoolClient, country: string) =>
    c.query(
      `INSERT INTO site_settings (key, value) VALUES ('store_country', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [country]
    )

  const inStore = async (country: string, run: (c: PoolClient) => Promise<void>) => {
    const client = await db.getClient()
    try {
      await client.query('BEGIN')
      await client.query(MIGRATION)
      await setCountry(client, country)
      await run(client)
    } finally {
      await client.query('ROLLBACK')
      client.release()
    }
  }

  // Typed as 118 with 18% GST, so the form worked out 100 ex-GST.
  const product = async (c: PoolClient): Promise<string> => {
    const tag = uniqueSuffix()
    const r = await c.query(
      `INSERT INTO products (sku, name, slug, base_price, price_ex_gst, mrp, mrp_ex_gst, gst_percentage, is_active)
       VALUES ($1, $1, $1, 118, 100, 150, 127.12, 18, true) RETURNING id`,
      [`pe-${tag}`]
    )
    return r.rows[0].id
  }
  const prices = async (c: PoolClient, id: string) =>
    (
      await c.query(
        `SELECT base_price::float8 AS price, price_ex_gst::float8 AS ex, mrp_ex_gst::float8 AS mrp_ex, gst_percentage::float8 AS rate
         FROM products WHERE id = $1`,
        [id]
      )
    ).rows[0]

  it('a German store keeps the entered price on insert and on a later price change', () =>
    inStore('DE', async c => {
      const id = await product(c)
      expect(await prices(c, id)).toEqual({ price: 118, ex: 118, mrp_ex: 150, rate: 0 })
      await c.query('UPDATE products SET base_price = 130, price_ex_gst = 110.17, gst_percentage = 18 WHERE id = $1', [id])
      expect(await prices(c, id)).toEqual({ price: 130, ex: 130, mrp_ex: 150, rate: 0 })
    }))

  it('a German store charges variants, sub-variants and add-ons as entered', () =>
    inStore('DE', async c => {
      const id = await product(c)
      const v = (
        await c.query(
          `INSERT INTO product_variants (product_id, sku, variant_name, price, price_ex_gst, mrp, mrp_ex_gst, is_active)
           VALUES ($1, $2, $2, 59, 50, 80, 67.80, true) RETURNING id, price_ex_gst::float8 AS ex, mrp_ex_gst::float8 AS mrp_ex`,
          [id, `pev-${uniqueSuffix()}`]
        )
      ).rows[0]
      expect([v.ex, v.mrp_ex]).toEqual([59, 80])
      const sub = (
        await c.query(
          `INSERT INTO product_sub_variants (variant_id, product_id, sku, sub_variant_name, price, price_ex_gst, is_active)
           VALUES ($1, $2, $3, $3, 64.90, 55, true) RETURNING price_ex_gst::float8 AS ex`,
          [v.id, id, `pesv-${uniqueSuffix()}`]
        )
      ).rows[0]
      expect(sub.ex).toBe(64.9)
      const addon = (
        await c.query(
          `INSERT INTO product_addons (product_id, kind, name, price, gst_rate) VALUES ($1, 'service', 'Setup', 20, 18)
           RETURNING gst_rate::float8 AS rate`,
          [id]
        )
      ).rows[0]
      expect(addon.rate).toBe(0)
    }))

  it('an Indian store keeps the GST it was given', () =>
    inStore('IN', async c => {
      const id = await product(c)
      expect(await prices(c, id)).toEqual({ price: 118, ex: 100, mrp_ex: 127.12, rate: 18 })
      await c.query('UPDATE products SET base_price = 130, price_ex_gst = 110.17 WHERE id = $1', [id])
      expect(await prices(c, id)).toEqual({ price: 130, ex: 110.17, mrp_ex: 127.12, rate: 18 })
    }))

  it('reprice_as_entered re-saves the prices of a store that has just left India', () =>
    inStore('IN', async c => {
      const id = await product(c)
      await setCountry(c, 'DE')
      await c.query('SELECT public.reprice_as_entered()')
      expect(await prices(c, id)).toEqual({ price: 118, ex: 118, mrp_ex: 150, rate: 0 })
    }))
})
