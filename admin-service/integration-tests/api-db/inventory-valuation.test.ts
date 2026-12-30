// @vitest-environment node
//
// DB-backed (jeffi_test): Inventory > Valuation is at the selling price without the tax in it: in India the product's GST,
// abroad the store's own rates, as a counter sale at home is taxed. The table, its total, the filter, the export and the
// batch rows say the same. In a transaction rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { TAX_RATES_SQL, taxRateFromRow, workOutTax } from '@jeffi/gst'
import { buildWhere, exportQuery, normalizeQuery } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// Every query runs in the case's transaction, one after the other: it is one client.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null, last: Promise.resolve() as Promise<unknown> }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const rows = (client: PoolClient, sql: string, params?: unknown[]) => {
    const run = tx.last.then(() => client.query(sql, params))
    tx.last = run.catch(() => null)
    return run.then(r => r.rows)
  }
  return {
    ...real,
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await rows(tx.client, sql, params))[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? rows(tx.client, sql, params) : real.queryMany(sql, params)),
  }
})
vi.mock('@/lib/auth/jwt', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/auth/jwt')>()),
  authenticateAdmin: async () => ({ adminId: 'valuation-admin', role: 'manager', scopes: ['inventory:read'] }),
}))

type Rate = [country: string, rate: number, opts?: { region?: [code: string, name: string]; cls?: 'standard' | 'reduced'; onTop?: boolean }]
const CLASSES = ['standard', 'reduced', 'zero', 'exempt'] as const

describe.skipIf(!API_DB_ENABLED)('the stock valuation (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let stock: typeof import('@admin/app/api/(admin)/admin/inventory/stock/route')
  let entity: typeof import('@/lib/filters/entities/inventory')
  let c: PoolClient
  const tag = uniqueSuffix()

  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows
  const id = async (text: string, params: unknown[]) => (await sql(`${text} RETURNING id`, params))[0].id as string
  /** The store's own: its settings, its rates, and one product of each tax class in stock. */
  const open = async (settings: Record<string, string>, rates: Rate[] = []) => {
    await sql(`DELETE FROM site_settings WHERE key IN ('store_country', 'tax_regime', 'prices_include_tax', 'business_state')`)
    await sql(`INSERT INTO site_settings (key, value) SELECT k, v FROM unnest($1::text[], $2::text[]) AS s(k, v)`, [Object.keys(settings), Object.values(settings)])
    await sql('DELETE FROM tax_rates')
    for (const [country, rate, { region = [null, null], cls = 'standard', onTop = false } = {}] of rates)
      await sql(`INSERT INTO tax_rates (name, country, region, region_name, tax_class, rate, on_top) VALUES ('Tax', $1, $2, $3, $4, $5, $6)`, [country, ...region, cls, rate, onTop])
  }
  const product = (cls: string, price: number, qty = 10, gst = 0) =>
    id(`INSERT INTO products (sku, name, slug, base_price, gst_percentage, tax_class, inventory_quantity, is_active) VALUES ($1, $1, $1, $2, $3, $4, $5, true)`, [`val-${tag}-${cls}`, price, gst, cls, qty])

  const get = async (params: string) =>
    (await stock.GET(await apiRequest('GET', `http://localhost/api/admin/inventory/stock?${params}`))).json()
  const table = async (extra = '') => {
    const { products } = await get(`view=valuation&limit=200&search=val-${tag}${extra}`)
    const { totalValue, totalValueInclGst } = await get(`view=valuation_totals&fresh=1&search=val-${tag}${extra}`)
    return { rows: Object.fromEntries(products.map((r: any) => [r.row_sku.replace(`val-${tag}-`, ''), Number(r.cost_price)])), totalValue, totalValueInclGst }
  }
  const exported = async () => {
    const q = exportQuery(entity.VALUATION_ENTITY, normalizeQuery(entity.VALUATION_ENTITY, { search: `val-${tag}` }), { limit: 50 })!
    return Object.fromEntries((await sql(q.sql, q.params)).map(r => [r.sku.replace(`val-${tag}-`, ''), Number(r.value)]))
  }
  /** What a counter sale of one piece at 100 would leave without its tax, by class. */
  const counter = async (country: string, state: string | null) => {
    const rates = (await sql(TAX_RATES_SQL)).map(taxRateFromRow)
    const taxOf = (taxClass: string) => workOutTax({ parts: [{ amount: 100, taxClass }], rates, to: { country, region: state }, home: country, pricesIncludeTax: true, currency: 'EUR' }).parts[0].tax
    return Object.fromEntries(CLASSES.map(cls => [cls, Math.round((100 - taxOf(cls)) * 100) / 100]))
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    stock = await import('@admin/app/api/(admin)/admin/inventory/stock/route')
    entity = await import('@/lib/filters/entities/inventory')
  }, 180_000)
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('takes the GST out of a price in India, whatever rates stand in the table', async () => {
    await open({ store_country: 'IN' }, [['IN', 50], ['DE', 19]])
    await product('standard', 118, 10, 18)
    await product('reduced', 105, 10, 5)
    expect(await table()).toEqual({ rows: { standard: 100, reduced: 100 }, totalValue: 2000, totalValueInclGst: 2230 })
    expect(await exported()).toEqual({ standard: 1000, reduced: 1000 })
  })

  it("takes a German store's VAT out of its prices, by the product's class", async () => {
    await open({ store_country: 'DE', tax_regime: 'simple', prices_include_tax: 'true' }, [['DE', 19], ['DE', 7, { cls: 'reduced' }], ['AT', 20], ['AT', 10, { cls: 'reduced' }]])
    const standard = await product('standard', 119)
    await product('reduced', 107)
    await product('zero', 50)
    await product('exempt', 60)
    expect(await table()).toEqual({ rows: { standard: 100, reduced: 100, zero: 50, exempt: 60 }, totalValue: 3100, totalValueInclGst: 3360 })
    expect(await exported()).toEqual({ standard: 1000, reduced: 1000, zero: 500, exempt: 600 })

    // The filter asks for the value the table shows: 1,000 and not 1,190.
    const within = async (value: Record<string, string>) => {
      const { where, params } = buildWhere(entity.VALUATION_ENTITY, normalizeQuery(entity.VALUATION_ENTITY, { search: `val-${tag}`, ...value }))
      return (await sql(`SELECT p.tax_class FROM products p ${where} ORDER BY 1`, params)).map(r => r.tax_class)
    }
    expect(await within({ value_min: '1000', value_max: '1000' })).toEqual(['reduced', 'standard'])
    expect(await within({ value_min: '1001' })).toEqual([])

    // Variants are sold at their own prices, a batch is worth the price of its variant.
    await sql(`UPDATE products SET has_variants = true WHERE id = $1`, [standard])
    const variant = async (sku: string, price: number) =>
      id(`INSERT INTO product_variants (product_id, sku, variant_name, price, inventory_quantity, is_active) VALUES ($1, $2, $2, $3, 4, true)`, [standard, `val-${tag}-${sku}`, price])
    await variant('small', 59.5)
    const large = await variant('large', 238)
    await id(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, inventory_quantity, is_active) VALUES ($1, $2, $3, $3, 297.5, 4, true)`, [standard, large, `val-${tag}-red`])
    await sql(`INSERT INTO product_batches (product_id, variant_id, lot_number, quantity, quantity_remaining) VALUES ($1, $2, 'L1', 4, 4)`, [standard, large])
    expect((await table()).rows).toEqual({ small: 50, red: 250, reduced: 100, zero: 50, exempt: 60 })
    expect((await get(`view=batch_valuation&product_id=${standard}`)).batches.map((b: any) => Number(b.unit_cost))).toEqual([200])
  })

  it('leaves a price as it is where it holds no tax', async () => {
    const rates: Rate[] = [['DE', 19], ['US', 7.25, { region: ['CA', 'California'] }]]
    const stores: Record<string, string>[] = [
      { store_country: 'DE' },
      { store_country: 'DE', tax_regime: 'none', prices_include_tax: 'true' },
      { store_country: 'DE', tax_regime: 'simple', prices_include_tax: 'false' },
      // A store of the United States that never said so: its prices leave the sales tax out.
      { store_country: 'US', tax_regime: 'simple', business_state: 'California' },
      // No rate for its own country.
      { store_country: 'FR', tax_regime: 'simple', prices_include_tax: 'true' },
    ]
    await product('standard', 119)
    for (const settings of stores) {
      await open(settings, rates)
      expect(await table(), JSON.stringify(settings)).toMatchObject({ rows: { standard: 119 }, totalValue: 1190 })
      expect(await exported()).toEqual({ standard: 1190 })
    }
  }, 30_000)

  it('finds the rate a counter sale at home is taxed with', async () => {
    const CANADA: Rate[] = [
      ['CA', 5],
      ['CA', 9.975, { region: ['QC', 'Québec'], onTop: true }],
      ['CA', 13, { region: ['ON', 'Ontario'] }],
      ['CA', 8, { region: ['ON', 'Ontario'], cls: 'reduced' }],
      ['CA', 2, { cls: 'reduced' }],
    ]
    const stores: [settings: Record<string, string>, rates: Rate[]][] = [
      [{ store_country: 'DE' }, [['DE', 19], ['DE', 7, { cls: 'reduced' }]]],
      [{ store_country: 'DE' }, [['DE', 19]]],
      // A reduced rate alone: nothing is charged without a standard one.
      [{ store_country: 'DE' }, [['DE', 7, { cls: 'reduced' }]]],
      [{ store_country: 'CA' }, CANADA],
      [{ store_country: 'CA', business_state: ' quebec ' }, CANADA],
      [{ store_country: 'CA', business_state: 'QC' }, CANADA],
      [{ store_country: 'CA', business_state: 'Ontario' }, CANADA],
      [{ store_country: 'CA', business_state: 'Manitoba' }, CANADA],
    ]
    for (const cls of CLASSES) await product(cls, 100, 1)
    const seen: number[] = []
    for (const [settings, rates] of stores) {
      await open({ ...settings, tax_regime: 'simple', prices_include_tax: 'true' }, rates)
      const { rows } = await table()
      expect(rows, JSON.stringify([settings, rates])).toEqual(await counter(settings.store_country, settings.business_state ?? null))
      seen.push(rows.standard)
    }
    // 19%, 19%, none, 5%, 5% + 9.975%, the same, 13%, 5%.
    expect(seen).toEqual([84.03, 84.03, 100, 95.24, 86.98, 86.98, 88.5, 95.24])
  }, 30_000)
})
