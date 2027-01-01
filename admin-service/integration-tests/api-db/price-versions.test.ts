// @vitest-environment node
//
// DB-backed (jeffi_test): the triggers append a version of every price, whoever changes it, and 2027-01-01_price_versions.sql
// brings in the prices known from before. Each save is its own transaction, as in the app; the product is deleted afterwards.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../database/migrations/2027-01-01_price_versions.sql'), 'utf8')

describe.skipIf(!API_DB_ENABLED)('price versions (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let versions: typeof import('@/lib/catalog/price-versions')
  const tag = uniqueSuffix()
  const made: string[] = []
  let supplier = ''

  const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows[0] as any
  /** One save: its statements share a transaction. */
  const save = async (...steps: [string, unknown[]?][]) => {
    const c = await db.getClient()
    try {
      await c.query('BEGIN')
      await c.query(`SELECT set_config('audit.actor', 'price-test', true)`)
      for (const [sql, params] of steps) await c.query(sql, params)
      await c.query('COMMIT')
    } catch (e) {
      await c.query('ROLLBACK')
      throw e
    } finally {
      c.release()
    }
  }
  const product = async (name: string, hasVariants = false) => {
    const { id } = await one(
      `INSERT INTO products (sku, name, slug, base_price, price_ex_gst, mrp, mrp_ex_gst, discount_pct, cost_price, gst_percentage, has_variants, is_active)
       VALUES ($1, $1, $1, 118, 100, 236, 200, 50, 60, 18, $2, true) RETURNING id`,
      [`pv-${name}-${tag}`, hasVariants]
    )
    made.push(id)
    return id as string
  }
  const line = async (id: string, kind: string, item?: string, suppliers = true) =>
    (await versions.getPriceVersions(id, { item, suppliers }))!.lines.filter(l => l.kind === kind).map(l => l.versions.map(v => v.value))

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    versions = await import('@/lib/catalog/price-versions')
    supplier = (await one(`INSERT INTO suppliers (name) VALUES ($1) RETURNING id`, [`pv-supplier-${tag}`])).id
  })
  afterAll(async () => {
    for (const id of made) await db.query('DELETE FROM products WHERE id = $1', [id])
    await db.query('DELETE FROM suppliers WHERE id = $1', [supplier])
    await endPool()
  })

  it('keeps each change of the item\'s own prices, with who did it, and nothing for a stock change', async () => {
    const id = await product('own')
    await save([`UPDATE products SET base_price = 141.60, price_ex_gst = 120, discount_pct = 40 WHERE id = $1`, [id]])
    await save([`UPDATE products SET inventory_quantity = 5 WHERE id = $1`, [id]])
    await save([`UPDATE products SET cost_price = NULL WHERE id = $1`, [id]])
    const data = (await versions.getPriceVersions(id, { suppliers: true }))!
    const of = (k: string) => data.lines.find(l => l.kind === k)!.versions
    expect(of('selling').map(v => [v.n, v.value, v.exTax, v.change, v.by])).toEqual([
      [1, 118, 100, null, null],
      [2, 141.6, 120, 20, 'price-test'],
    ])
    expect(of('mrp').map(v => v.value)).toEqual([236])
    expect(of('discount').map(v => [v.value, v.change])).toEqual([[50, null], [40, -10]])
    expect(of('cost').map(v => v.value)).toEqual([60, null])
    expect(data.saves.map(s => s.changes.map(c => c.kind))).toEqual([['cost'], ['selling', 'discount']])
    expect(data.items[0].changes).toBe(3)
  })

  it('follows variants and sub-variants, and leaves out the "from" price of a product that has them', async () => {
    const id = await product('levels', true)
    const v = (await one(`INSERT INTO product_variants (product_id, sku, variant_name, price, cost_price) VALUES ($1, $2, 'Red', 50, 20) RETURNING id`, [id, `pv-v-${tag}`])).id
    const s = (await one(`INSERT INTO product_sub_variants (variant_id, product_id, sku, sub_variant_name, price) VALUES ($1, $2, $3, 'Small', 40) RETURNING id`, [v, id, `pv-s-${tag}`])).id
    await save([`UPDATE product_sub_variants SET price = 44 WHERE id = $1`, [s]])
    await save([`UPDATE products SET base_price = 44 WHERE id = $1`, [id]])
    expect(await line(id, 'selling', 'product')).toEqual([])
    expect(await line(id, 'selling', v)).toEqual([[50]])
    expect(await line(id, 'selling', s)).toEqual([[40, 44]])
    const data = (await versions.getPriceVersions(id, { suppliers: true }))!
    expect(data.item).not.toBe('product')
    expect(data.items.map(i => [i.key, i.variantName, i.subVariantName, i.changes])).toEqual([
      ['product', null, null, 0],
      [v, 'Red', null, 0],
      [s, 'Red', 'Small', 1],
    ])
    // The sub-variant goes, its versions with it.
    await save([`DELETE FROM product_sub_variants WHERE id = $1`, [s]])
    expect((await one(`SELECT count(*)::int AS n FROM price_versions WHERE sub_variant_id = $1`, [s])).n).toBe(0)
  })

  it('follows each supplier: a new dated row is one version, a removed supplier ends the price, hidden without purchasing', async () => {
    const id = await product('supplier')
    const row = (list: number, pct: number, cost: number): [string, unknown[]] => [
      `INSERT INTO product_suppliers (product_id, supplier_id, unit_cost, list_price, discount_pct, effective_date, is_active) VALUES ($1, $2, $3, $4, $5, CURRENT_DATE, true)`,
      [id, supplier, cost, list, pct],
    ]
    const off: [string, unknown[]] = [`UPDATE product_suppliers SET is_active = false WHERE product_id = $1 AND is_active`, [id]]
    await save(row(100, 33.3333, 66.67))
    await save(off, row(110, 33.3333, 73.33))
    expect(await line(id, 'supplier_list')).toEqual([[100, 110]])
    expect(await line(id, 'supplier_cost')).toEqual([[66.6667, 73.3334]])
    await save(off)
    expect(await line(id, 'supplier_cost')).toEqual([[66.6667, 73.3334, null]])
    const hidden = (await versions.getPriceVersions(id, { suppliers: false }))!
    expect(hidden.lines.some(l => l.kind.startsWith('supplier'))).toBe(false)
    expect(JSON.stringify(hidden)).not.toContain(supplier)
  })

  it('follows units, services, sales channels and subscription intervals, to the day they are removed', async () => {
    const id = await product('rest')
    const unit = (await one(`INSERT INTO product_units (product_id, unit, factor, price_override) VALUES ($1, 'pack', 20, 2000) RETURNING id`, [id])).id
    const addon = (await one(`INSERT INTO product_addons (product_id, kind, name, price) VALUES ($1, 'service', 'Fitting', 300) RETURNING id`, [id])).id
    await save([`INSERT INTO marketplace_listings (channel, product_id, our_sku, status, listed_price) VALUES ('flipkart', $1, $2, 'live', 150)`, [id, `pv-l-${tag}`]])
    await save([`UPDATE products SET subscription_prices = '{"monthly": 99}' WHERE id = $1`, [id]])
    await save(
      [`UPDATE product_units SET price_override = 1900 WHERE id = $1`, [unit]],
      [`UPDATE product_addons SET price = 350 WHERE id = $1`, [addon]],
      [`UPDATE marketplace_listings SET listed_price = 155 WHERE product_id = $1`, [id]],
      [`UPDATE products SET subscription_prices = '{"monthly": 89}' WHERE id = $1`, [id]]
    )
    expect(await line(id, 'unit')).toEqual([[2000, 1900]])
    expect(await line(id, 'service')).toEqual([[300, 350]])
    expect(await line(id, 'channel')).toEqual([[150, 155]])
    expect(await line(id, 'subscription')).toEqual([[99, 89]])
    expect((await versions.getPriceVersions(id, { suppliers: true }))!.saves[0].changes).toHaveLength(4)
    // Replaced within one save at the same price: no version.
    await save([`DELETE FROM product_units WHERE id = $1`, [unit]], [`INSERT INTO product_units (product_id, unit, factor, price_override) VALUES ($1, 'pack', 20, 1900)`, [id]])
    expect(await line(id, 'unit')).toEqual([[2000, 1900]])
    await save([`DELETE FROM product_units WHERE product_id = $1`, [id]], [`DELETE FROM product_addons WHERE id = $1`, [addon]])
    expect(await line(id, 'unit')).toEqual([[2000, 1900, null]])
    expect(await line(id, 'service')).toEqual([[300, 350, null]])
  })

  it('deletes a product with all its prices', async () => {
    const id = await product('gone')
    await save([`INSERT INTO product_units (product_id, unit, factor, price_override) VALUES ($1, 'pack', 5, 500)`, [id]])
    await save([`DELETE FROM products WHERE id = $1`, [id]])
    expect((await one(`SELECT count(*)::int AS n FROM price_versions WHERE product_id = $1`, [id])).n).toBe(0)
  })

  it('the release brings in older prices from the price history, the suppliers\' dated rows and the change log, once', async () => {
    const id = await product('older')
    await db.query(`UPDATE products SET created_at = now() - interval '90 days' WHERE id = $1`, [id])
    await db.query(
      `INSERT INTO product_suppliers (product_id, supplier_id, unit_cost, effective_date, created_at, is_active)
       VALUES ($1, $2, 55, CURRENT_DATE - 60, now() - interval '60 days', false), ($1, $2, 58, CURRENT_DATE - 10, now() - interval '10 days', true)`,
      [id, supplier]
    )
    await db.query(`DELETE FROM product_price_history WHERE product_id = $1`, [id])
    await db.query(
      `INSERT INTO product_price_history (product_id, price, price_ex_gst, mrp, recorded_at) VALUES ($1, 130, 110.17, 236, now() - interval '20 days'), ($1, 118, 100, 236, now() - interval '5 days')`,
      [id]
    )
    await db.query(
      `INSERT INTO admin_audit_log (action, entity_type, entity_id, summary, diff, metadata, created_at)
       VALUES ('update', 'products', $1, 'x', '{"cost_price": {"from": 45, "to": 60}}', '{"actor": "older-hand"}', now() - interval '30 days')`,
      [id]
    )
    // As on the day of the release: no versions yet.
    await db.query(`DELETE FROM price_versions`)
    const run = async () => {
      const c = await db.getClient()
      try {
        await c.query(MIGRATION)
      } finally {
        c.release()
      }
    }
    await run()
    const after = (await versions.getPriceVersions(id, { suppliers: true }))!
    const of = (k: string) => after.lines.find(l => l.kind === k)!.versions
    expect(of('selling').map(v => [v.value, v.history])).toEqual([[130, true], [118, true]])
    expect(of('cost').map(v => [v.value, v.by])).toEqual([[45, null], [60, 'older-hand']])
    expect(of('supplier_cost').map(v => v.value)).toEqual([55, 58])
    const count = async () => (await one(`SELECT count(*)::int AS n FROM price_versions`)).n
    const n = await count()
    await run()
    expect(await count()).toBe(n)
  })
})
