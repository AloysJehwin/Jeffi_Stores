// @vitest-environment node
//
// DB-backed (jeffi_test): which products a sales channel lists. The nearest choice counts, a choice for the product
// takes its options along, and "wait until I choose them" changes nothing for the products that are there.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const actor = { adminId: null, email: 'choice@jeffi.test' }

describe.skipIf(!API_DB_ENABLED)('the products a channel lists (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let choice: typeof import('@/lib/channels/product-choice')
  const tag = uniqueSuffix()
  const ids = { plain: '', options: '', red: '', blue: '', small: '', large: '', digital: '' }

  const id = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id::text`, params))!.id
  const product = (name: string, digital = false) =>
    id(`INSERT INTO products (sku, name, slug, base_price, is_digital) VALUES ($1, $1, $1, 100, $2)`, [`choice-${name}-${tag}`, digital])
  /** What the SQL says, as the lists and the filters read it. */
  const listed = async (channel: 'ajio' | 'gmc' = 'ajio') =>
    (await db.queryMany<{ id: string }>(`SELECT p.id::text FROM products p WHERE p.sku LIKE $1 AND ${choice.listedSql(channel)} ORDER BY p.sku`, [`choice-%${tag}`])).map(r => r.id)
  const units = async (channel: 'ajio' | 'gmc' = 'ajio') => {
    const u = choice.unitsSql(channel)
    const row = await db.queryOne<{ listed: number; all: number }>(
      `SELECT x.listed, x.all FROM products p CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE ${u.listed})::int AS listed, count(*)::int AS all FROM ${u.from}) x WHERE p.id = $1`,
      [ids.options]
    )
    return [row!.listed, row!.all]
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    choice = await import('@/lib/channels/product-choice')
    ids.plain = await product('plain')
    ids.options = await product('options')
    await db.query(`UPDATE products SET has_variants = true WHERE id = $1`, [ids.options])
    ids.digital = await product('digital', true)
    const option = (name: string) => id(`INSERT INTO product_variants (product_id, sku, variant_name) VALUES ($1, $2, $3)`, [ids.options, `${name}-${tag}`, name])
    ids.red = await option('red')
    ids.blue = await option('blue')
    const size = (name: string) =>
      id(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name) VALUES ($1, $2, $3, $4)`, [ids.options, ids.blue, `${name}-${tag}`, name])
    ids.small = await size('small')
    ids.large = await size('large')
  })
  beforeEach(async () => {
    await db.query(`DELETE FROM channel_products WHERE channel IN ('ajio', 'gmc', 'meta_ads')`)
    await db.query(`DELETE FROM site_settings WHERE key IN ('ajio_new_products', 'gmc_new_products')`)
  })
  afterAll(async () => {
    await db.query(`DELETE FROM products WHERE sku LIKE $1`, [`choice-%${tag}`])
    await db.query(`DELETE FROM channel_products WHERE channel IN ('ajio', 'gmc', 'meta_ads')`)
    await db.query(`DELETE FROM site_settings WHERE key IN ('ajio_new_products', 'gmc_new_products')`)
    await db.query(`DELETE FROM channel_change_log WHERE admin_email = $1`, [actor.email])
    await endPool()
  })

  it('lists everything as long as nobody chose', async () => {
    const gate = await choice.loadProductGate('ajio')
    expect([gate.allows(ids.plain), gate.allows(ids.options, ids.red), gate.allows(ids.options, ids.blue, ids.small)]).toEqual([true, true, true])
    expect(await listed()).toEqual([ids.digital, ids.options, ids.plain])
    expect(await units()).toEqual([3, 3])
  })

  it('takes a product off with its options, and lists one option of it alone', async () => {
    const off = await choice.setListed('ajio', { productIds: [ids.options, ids.plain] }, false, actor)
    expect(off).toMatchObject({ ok: true, summary: '2 products: taken off AJIO', result: { chosen: 2, changed: 2 } })
    expect(await listed()).toEqual([ids.digital])

    const on = await choice.setListed('ajio', { units: [{ productId: ids.options, variantId: ids.blue, subVariantId: ids.small }] }, true, actor)
    expect(on.summary).toContain('1 option: listed on AJIO')
    const gate = await choice.loadProductGate('ajio', [ids.options])
    expect([gate.allows(ids.options), gate.allows(ids.options, ids.red), gate.allows(ids.options, ids.blue), gate.allows(ids.options, ids.blue, ids.large)]).toEqual([false, false, false, false])
    expect(gate.allows(ids.options, ids.blue, ids.small)).toBe(true)
    expect(await listed()).toEqual([ids.digital, ids.options])
    expect(await units()).toEqual([1, 3])

    // Choosing the product again brings all of it back.
    await choice.setListed('ajio', { productIds: [ids.options] }, true, actor)
    expect(await units()).toEqual([3, 3])
    expect((await db.queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM channel_products WHERE channel = 'ajio' AND product_id = $1`, [ids.options]))!.n).toBe(1)
  })

  it('an option takes its sub-options along, on a channel that sells them one by one', async () => {
    const small = { productId: ids.options, variantId: ids.blue, subVariantId: ids.small }
    await choice.setListed('ajio', { units: [small] }, false, actor)
    expect(await units()).toEqual([2, 3])
    await choice.setListed('ajio', { units: [small, { productId: ids.options, variantId: ids.blue }] }, false, actor)
    expect(await units()).toEqual([1, 3])
    expect((await choice.loadProductGate('ajio')).allows(ids.options, ids.blue, ids.small)).toBe(false)
    // Google knows options only.
    expect(await units('gmc')).toEqual([2, 2])
    expect((await choice.setListed('gmc', { units: [small] }, false, actor)).result).toMatchObject({ chosen: 0, changed: 0 })
  })

  it('names what a choice changed, and logs it', async () => {
    await choice.setListed('ajio', { productIds: [ids.plain] }, false, actor)
    const both = await choice.setListed('ajio', { query: { sql: `SELECT id FROM products WHERE sku LIKE $1 AND base_price < $2`, params: [`choice-%${tag}`, 1000] } }, false, actor)
    expect(both.result).toMatchObject({ chosen: 3, changed: 2 })
    expect((await choice.batchProducts('ajio', both.result!.batch)).sort()).toEqual([ids.options, ids.digital].sort())
    const log = await db.queryMany<{ action: string; summary: string }>(`SELECT action, summary FROM channel_change_log WHERE admin_email = $1 AND entity_id = $2 ORDER BY created_at DESC`, [actor.email, ids.plain])
    expect(log[0]).toEqual({ action: 'products.take_off', summary: `choice-plain-${tag}: taken off AJIO` })

    // The same choice again changes nothing, and says nothing.
    const again = await choice.setListed('ajio', { productIds: [ids.plain] }, false, actor)
    expect(again).toMatchObject({ ok: true, result: { chosen: 1, changed: 0 } })
    expect(again.logId).toBeUndefined()
  })

  it('Google and Meta read it in their own queries', async () => {
    const { fetchProductsForPush } = await import('@/lib/merchant/product-fetch')
    const { listSyncableProducts, loadCatalogItems } = await import('@/lib/social/catalog')
    const { searchAdProducts } = await import('@/lib/meta-ads/creative')
    expect((await fetchProductsForPush({ productIds: [ids.plain] })).map((p: any) => p.id)).toEqual([ids.plain])
    expect(await fetchProductsForPush({ productIds: [] })).toEqual([])

    const mine = (list: { id: string }[]) => list.map(p => p.id).filter(p => Object.values(ids).includes(p)).sort()
    expect(mine(await listSyncableProducts())).toEqual([ids.plain, ids.options].sort())
    await choice.setListed('meta_ads', { productIds: [ids.plain] }, false, actor)
    expect(mine(await listSyncableProducts())).toEqual([ids.options])
    expect(mine(await searchAdProducts(tag))).toEqual([ids.options, ids.digital].sort())
    expect((await loadCatalogItems([ids.plain, ids.options])).off).toEqual([`choice-plain-${tag}`])
  })

  it('new products wait once the store says so, and the ones it has stay', async () => {
    await choice.setListed('ajio', { productIds: [ids.plain] }, false, actor)
    const before = await choice.newProductsRule('ajio')
    expect(before.rule).toBe('list')
    await choice.setNewProductsRule('ajio', 'wait', actor)
    expect(await choice.newProductsRule('ajio')).toEqual({ rule: 'wait', undecided: 0 })
    expect(await listed()).toEqual([ids.options])

    const fresh = await product('new')
    expect(await listed()).toEqual([ids.options])
    expect((await choice.loadProductGate('ajio')).allows(fresh)).toBe(false)
    expect((await choice.newProductsRule('ajio')).undecided).toBe(1)

    await choice.setNewProductsRule('ajio', 'list', actor)
    expect((await choice.loadProductGate('ajio')).allows(fresh)).toBe(true)
    expect((await choice.loadProductGate('ajio')).allows(ids.plain)).toBe(false)
    expect((await choice.loadProductGate('gmc')).allows(ids.plain)).toBe(true)
  })
})
