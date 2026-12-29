// @vitest-environment node
//
// DB-backed test (jeffi_test tier): the shop sorts, filters and compares by the price its cards say. Of a product with options
// that is the lowest one's, whatever stands in the product's own price field; of one sold only by the box, the box's.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const h = vi.hoisted(() => ({ gst: true, category: '' }))
vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)
vi.mock('@/lib/catalog/site-controls', async original => {
  const real = await original<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: h.gst }) }
})
// The feed reads the whole shop: here only this file's category.
vi.mock('@/lib/catalog/product-cards', async original => {
  const real = await original<typeof import('@/lib/catalog/product-cards')>()
  return { ...real, getProductCards: (o: Parameters<typeof real.getProductCards>[0]) => real.getProductCards({ ...o, where: `${o.where} AND p.category_id = '${h.category}'` }) }
})

const tag = uniqueSuffix()
const uid = (n: number) => `${tag.slice(0, 8)}-${tag.slice(8, 12)}-4000-9000-0000000000${String(n).padStart(2, '0')}`
const CATEGORY = uid(1)
const slug = `by-price-${tag}`

// Prices with 18% GST. The card says: ₹100 (MRP 120), ₹40, ₹236 a box (MRP 300), then the lowest options: ₹50 (MRP 80), ₹30 (MRP 60),
// ₹70 of a sub-option, ₹45 beside a cheaper one that is switched off, and ₹100 at its full MRP. The one at ₹40 has a discount of 5%
// but no MRP, so its card says "Sale" without a number.
const NAMES = ['plain', 'cheap', 'boxed', 'options', 'stale', 'subs', 'gone', 'full'] as const
type Name = (typeof NAMES)[number]
const id = (name: Name) => uid(11 + NAMES.indexOf(name))
const names = (ids: string[]) => ids.map(i => NAMES[NAMES.findIndex(n => id(n) === i)])

describe.skipIf(!API_DB_ENABLED)('the shop by the price on its cards (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let list: typeof import('@/lib/catalog/listing-model')
  let site: typeof import('@/lib/site/composed-data')

  const listed = async (params: Record<string, string>) => names(((await list.getListingProducts({ category: slug, ...params })).products as { id: string }[]).map(p => p.id))
  const designed = async (q: object) => names((await site.productsFor({ category: slug, sort: 'new', limit: 24, ...q } as never)).map(p => p.id as string))

  beforeAll(async () => {
    requireTestDb()
    h.category = CATEGORY
    db = await import('@/lib/shared/db')
    list = await import('@/lib/catalog/listing-model')
    site = await import('@/lib/site/composed-data')
    await db.query(`INSERT INTO categories (id, name, slug, is_active) VALUES ($1, $2, $2, TRUE)`, [CATEGORY, slug])
    const own: Record<Name, [number, number | null, number | null, boolean]> = {
      plain: [100, 84.75, 120, false],
      cheap: [40, 33.9, null, false],
      boxed: [23.6, 20, 30, false],
      options: [0, null, null, true],
      stale: [999, 846.61, null, true],
      subs: [0, null, null, true],
      gone: [0, null, null, true],
      full: [0, null, 100, true],
    }
    for (const n of NAMES)
      await db.query(
        `INSERT INTO products (id, sku, name, slug, category_id, base_price, price_ex_gst, mrp, gst_percentage, has_variants, is_active, stock_status)
         VALUES ($1::uuid, 'BYPRICE-' || $1::text, $2, 'by-price-' || $1::text, $3, $4, $5, $6, 18, $7, TRUE, 'In Stock')`,
        [id(n), n, CATEGORY, ...own[n]]
      )
    await db.query('UPDATE products SET discount_pct = 5 WHERE id = $1', [id('cheap')])
    let k = 30
    const option = async (of: Name, price: number, mrp: number | null, active = true) => {
      const v = uid(k++)
      await db.query(
        `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, mrp, is_active, stock_status)
         VALUES ($1::uuid, $2, 'Opt ' || $1::text, 'BYPRICE-' || $1::text, $3::numeric, round($3::numeric / 1.18, 2), $4, $5, 'In Stock')`,
        [v, id(of), price, mrp, active]
      )
      return v
    }
    await option('options', 500, 600)
    await option('options', 50, 80)
    await option('stale', 30, 60)
    await option('gone', 20, null, false)
    await option('gone', 45, null)
    await option('full', 100, null)
    const size = await option('subs', 5, null) // its sub-options are what is sold
    for (const price of [90, 70])
      await db.query(
        `INSERT INTO product_sub_variants (id, product_id, variant_id, sub_variant_name, sku, price, price_ex_gst, is_active, stock_status)
         VALUES ($1::uuid, $2, $3, 'Sub ' || $1::text, 'BYPRICE-' || $1::text, $4::numeric, round($4::numeric / 1.18, 2), TRUE, 'In Stock')`,
        [uid(k++), id('subs'), size, price]
      )
    await db.query(`INSERT INTO product_units (product_id, unit, factor, dimension, is_base, min_qty, qty_step) VALUES ($1, 'box', 10, 'count', TRUE, 1, 1)`, [id('boxed')])
  })

  beforeEach(() => {
    h.gst = true
  })

  afterAll(async () => {
    const all = NAMES.map(id)
    for (const table of ['product_units', 'product_sub_variants', 'product_variants']) await db.query(`DELETE FROM ${table} WHERE product_id = ANY($1::uuid[])`, [all]).catch(() => {})
    await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [all]).catch(() => {})
    await db.query('DELETE FROM product_price_history WHERE product_id = ANY($1::uuid[])', [all]).catch(() => {})
    await db.query('DELETE FROM categories WHERE id = $1', [CATEGORY]).catch(() => {})
    await endPool()
  })

  const CHEAPEST_FIRST = ['stale', 'cheap', 'gone', 'options', 'subs']
  const ON_SALE = ['boxed', 'cheap', 'options', 'plain', 'stale']

  it('sorts the list by it, up and down, and by how much is off', async () => {
    const up = await listed({ sort: 'price' })
    expect(up.slice(0, 5)).toEqual(CHEAPEST_FIRST)
    expect(up.slice(5, 7).sort()).toEqual(['full', 'plain'])
    expect(up[7]).toBe('boxed')
    expect((await listed({ sort: 'price', dir: 'desc' }))[0]).toBe('boxed')
    // 50%, 37.5%, 21.3%, 16.7%
    expect((await listed({ sort: 'discount' })).slice(0, 4)).toEqual(['stale', 'options', 'boxed', 'plain'])
  })

  it('filters the list by it, with GST or without as the cards say it', async () => {
    expect(await listed({ sort: 'price', maxPrice: '60' })).toEqual(['stale', 'cheap', 'gone', 'options'])
    expect((await listed({ sort: 'price', minPrice: '60' })).sort()).toEqual(['boxed', 'full', 'plain', 'subs'])
    expect(await listed({ sort: 'price', minPrice: '45', maxPrice: '50' })).toEqual(['gone', 'options'])
    h.gst = false // ₹50.00 is ₹42.37 there, ₹45.00 is ₹38.14
    expect(await listed({ sort: 'price', minPrice: '40', maxPrice: '50' })).toEqual(['options'])
  })

  it('the filter panel offers the cheapest to the dearest card, and counts as on sale what its card says is', async () => {
    const { getFilterFacets } = await import('@/lib/catalog/product-filters')
    const facets = (gst: boolean) => getFilterFacets(['p.category_id = $1::uuid'], [CATEGORY], gst)
    expect(await facets(true)).toMatchObject({ priceMin: 30, priceMax: 236, onSaleCount: 5, inStockCount: 8 })
    expect(await facets(false)).toMatchObject({ priceMin: 25.42, priceMax: 200, onSaleCount: 5 })
    expect((await listed({ onSale: '1' })).sort()).toEqual(ON_SALE)
  })

  it('a designed site sorts, filters and picks what is on sale by it', async () => {
    expect((await designed({ sort: 'price_asc' })).slice(0, 5)).toEqual(CHEAPEST_FIRST)
    expect((await designed({ sort: 'price_desc' }))[0]).toBe('boxed')
    expect(await designed({ sort: 'price_asc', maxPrice: 60 })).toEqual(['stale', 'cheap', 'gone', 'options'])
    expect((await designed({ minPrice: 101 })).sort()).toEqual(['boxed'])
    // ₹64 on a box, ₹30, ₹30, ₹20
    const onSale = await designed({ onSale: true, sort: 'discount' })
    expect([onSale[0], onSale.slice(1, 3).sort(), onSale.slice(3)]).toEqual(['boxed', ['options', 'stale'], ['plain', 'cheap']])
  })

  it("the homepage's row of offers holds options below their MRP, not one that only lacks a price of its own", async () => {
    const { buildProductRowSql } = await import('@/lib/catalog/homepage-data')
    const deps = { minPriceSql: 'NULL', soldAsSql: 'NULL', variantStockTotalSql: '0', variantMinMrpSql: 'NULL', totalSoldSql: '0' }
    const sql = buildProductRowSql('on_sale', null, deps).replace('WHERE p.is_active = true', `WHERE p.category_id = '${CATEGORY}' AND p.is_active = true`)
    const rows = names((await db.queryMany<{ id: string }>(sql, [50])).map(r => r.id))
    expect([rows[0], rows.slice(1, 3).sort(), rows.slice(3)]).toEqual(['boxed', ['options', 'stale'], ['plain', 'cheap']])
  })

  it('the endless feed fills its price and offer rows by it', async () => {
    const { homeFeedConfig } = await import('@/lib/catalog/home-feed-config')
    const { loadFeedPage } = await import('@/lib/catalog/home-feed')
    const row = async (kind: string) => {
      const page = await loadFeedPage({ seed: 7 }, { ...homeFeedConfig(null), kinds: [kind], bands: [60], repeat: false } as never)
      return names((page.rows as unknown as { products: { id: string }[] }[]).flatMap(r => r.products.map(p => p.id))).sort()
    }
    expect(await row('price')).toEqual(['cheap', 'gone', 'options', 'stale'])
    expect(await row('deals')).toEqual(ON_SALE)
  })

  it('add-ons beside a product cost no more than it does', async () => {
    const { bundleWith } = await import('@/lib/catalog/product-affinity')
    expect(names(await bundleWith({ id: id('options'), categoryId: CATEGORY, price: 50 }, 20)).sort()).toEqual(['cheap', 'gone', 'stale'])
  })

  it("tells the design assistant the shop's cheapest and dearest card", async () => {
    const all = await db.queryMany<{ id: string }>(`SELECT id FROM products WHERE is_active = true AND category_id = $1`, [CATEGORY])
    expect(all).toHaveLength(NAMES.length)
    const stats = await site.DATA_TOOLS.store_stats()
    expect(stats.min_price).toBeGreaterThan(0)
    expect(stats.on_sale).toBeGreaterThanOrEqual(ON_SALE.length)
  })
})
