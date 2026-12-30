// @vitest-environment node
//
// DB-backed (jeffi_test): the products of a sales channel as its console lists them. The Products page's filters, search
// and sort, the store's choice, and what the channel's syncs know of each product and option.
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'
import type { ProductChannel } from '@/lib/channels/product-channels'

const actor = { adminId: null, email: 'channel-list@jeffi.test' }

describe.skipIf(!API_DB_ENABLED)('the products of a sales channel (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let choice: typeof import('@/lib/channels/product-choice')
  let list: typeof import('@/lib/channels/product-list')
  let ready: typeof import('@/lib/channels/product-ready')
  let entities: typeof import('@/lib/filters/entities/channel-products')
  let run: typeof import('@/lib/filters/run')
  let filters: typeof import('@jeffi/list-filters')
  const tag = uniqueSuffix()
  const sku = (name: string) => `list-${name}-${tag}`
  const ids = { tools: '', drill: '', saw: '', gloves: '', s: '', m: '', l: '', off: '' }

  const id = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id::text`, params))!.id
  const product = (name: string, more: { active?: boolean; draft?: boolean; digital?: boolean; price?: number; category?: string } = {}) =>
    id(
      `INSERT INTO products (sku, name, slug, base_price, inventory_quantity, is_active, is_draft, is_digital, category_id, search_vector)
       VALUES ($1::varchar, $2::varchar, $1::varchar, $3, 7, $4, $5, $6, $7, to_tsvector('simple', $2::varchar || ' ' || $1::varchar))`,
      [sku(name), `${name} ${tag}`, more.price ?? 100, more.active ?? true, more.draft ?? false, more.digital ?? false, more.category ?? null]
    )
  const query = (channel: ProductChannel, params: Record<string, string> = {}) =>
    filters.normalizeQuery(entities.channelProductsEntity(channel), new URLSearchParams({ search: tag, ...params }))
  /** The names the list shows for a filter, in its order. */
  const shown = async (channel: ProductChannel, params: Record<string, string> = {}, sort = 'name', dir = 'asc') =>
    (await list.channelProducts(channel, query(channel, params), { sort, dir, page: 1, pageSize: 50 })).rows.map(r => r.name.split(' ')[0])

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    choice = await import('@/lib/channels/product-choice')
    list = await import('@/lib/channels/product-list')
    ready = await import('@/lib/channels/product-ready')
    entities = await import('@/lib/filters/entities/channel-products')
    run = await import('@/lib/filters/run')
    filters = await import('@jeffi/list-filters')
    ids.tools = await id(`INSERT INTO categories (name, slug) VALUES ($1::varchar, $1::varchar)`, [`tools-${tag}`])
    ids.drill = await product('drill', { category: ids.tools, price: 900 })
    ids.saw = await product('saw', { price: 300 })
    ids.gloves = await product('gloves')
    ids.off = await product('off', { active: false })
    await product('draft', { draft: true })
    await product('ebook', { digital: true })
    await db.query(`UPDATE products SET has_variants = true WHERE id = $1`, [ids.gloves])
    const option = (name: string, price: number) =>
      id(`INSERT INTO product_variants (product_id, sku, variant_name, price, inventory_quantity) VALUES ($1, $2, $3, $4, 2)`, [ids.gloves, sku(name), name, price])
    ids.s = await option('s', 40)
    ids.m = await option('m', 50)
    ids.l = await option('l', 60)
    await db.query(`INSERT INTO product_images (product_id, file_name, image_url, thumbnail_url, is_primary) VALUES ($1, 'drill.jpg', 'https://cdn.test/drill.jpg', 'https://cdn.test/drill-s.jpg', true)`, [ids.drill])
  })
  beforeEach(async () => {
    await db.query(`DELETE FROM channel_products WHERE product_id IN (SELECT id FROM products WHERE sku LIKE $1)`, [`list-%${tag}`])
    ready.forgetWaiting()
  })
  afterAll(async () => {
    await db.query(`DELETE FROM marketplace_inventory_state WHERE marketplace_sku LIKE $1`, [`%${tag}`])
    await db.query(`DELETE FROM amazon_inventory_state WHERE sku LIKE $1`, [`list-%${tag}`])
    await db.query(`DELETE FROM amazon_listing_status WHERE sku LIKE $1`, [`list-%${tag}`])
    await db.query(`DELETE FROM merchant_gmc_status WHERE offer_id LIKE $1`, [`list-%${tag}`])
    await db.query(`DELETE FROM products WHERE sku LIKE $1`, [`list-%${tag}`])
    await db.query(`DELETE FROM categories WHERE id = $1`, [ids.tools])
    await db.query(`DELETE FROM channel_change_log WHERE admin_email = $1`, [actor.email])
    await endPool()
  })

  it('shows what could be sold there, filtered and sorted as the Products page', async () => {
    for (const channel of ['amazon', 'flipkart', 'myntra', 'ajio', 'gmc', 'meta_ads'] as const) {
      expect(await shown(channel)).toEqual(['drill', 'gloves', 'off', 'saw'])
      expect(await shown(channel, { listed: 'false' })).toEqual([])
    }
    expect(await shown('amazon', { category_id: ids.tools })).toEqual(['drill'])
    expect(await shown('amazon', { is_active: 'false' })).toEqual(['off'])
    expect(await shown('amazon', { price_min: '200' })).toEqual(['drill', 'saw'])
    expect(await shown('amazon', {}, 'price', 'desc')).toEqual(['drill', 'saw', 'off', 'gloves'])
    // Without a sort the best match leads, as there.
    expect((await shown('amazon', { search: `saw ${tag}` }, ''))[0]).toBe('saw')
    const page = await list.channelProducts('amazon', query('amazon'), { sort: 'name', dir: 'asc', page: 2, pageSize: 3 })
    expect([page.total, page.rows.map(r => r.name.split(' ')[0])]).toEqual([4, ['saw']])
  })

  it('the Products page itself takes a search sorted by a column', async () => {
    const { getFilteredProducts } = await import('@/lib/queries/catalog')
    const { products, total } = await getFilteredProducts({ search: tag, sort: 'price', dir: 'desc', limit: 2 })
    expect([total, products.map((p: any) => p.id)]).toEqual([5, [ids.drill, ids.saw]])
    // By an option's SKU too, as its counts and "all that match the filters" do.
    expect((await getFilteredProducts({ search: sku('s') })).products.map((p: any) => p.id)).toEqual([ids.gloves])
  })

  it('the Products page filters by any channel, in its rows, its counts and its export alike', async () => {
    const { getFilteredProducts, getProductsSummary } = await import('@/lib/queries/catalog')
    const { PRODUCTS_ENTITY } = await import('@/lib/filters/entities/products')
    const page = async (on: Record<string, string>) => {
      const q = filters.normalizeQuery(PRODUCTS_ENTITY, new URLSearchParams({ search: tag, ...on }))
      const { products, total } = await getFilteredProducts({ search: tag, attributes: on, sort: 'name', dir: 'asc' })
      expect([total, (await getProductsSummary(q)).total]).toEqual([products.length, products.length])
      const names = products.map((p: any) => p.name.split(' ')[0])
      expect(await exported(q)).toEqual(names)
      return names
    }
    const exported = async (q: Record<string, string>, picked?: string[]) => {
      const x = filters.exportQuery(PRODUCTS_ENTITY, q, { limit: 50, ids: picked })!
      return (await db.queryMany<{ name: string }>(x.sql, x.params)).map(p => p.name.split(' ')[0]).sort()
    }
    await choice.setListed('amazon', { productIds: [ids.saw, ids.off] }, false, actor)
    await choice.setListed('amazon', { units: [{ productId: ids.gloves, variantId: ids.l }] }, false, actor)
    await choice.setListed('gmc', { productIds: [ids.drill, ids.off] }, false, actor)
    expect(await page({ on_amazon: 'true' })).toEqual(['drill', 'gloves'])
    // A digital product can't be sold there.
    expect(await page({ on_amazon: 'false' })).toEqual(['ebook', 'off', 'saw'])
    expect(await page({ on_amazon: 'false', on_gmc: 'true' })).toEqual(['saw'])
    // Of the rows ticked there, the export takes those the filter shows.
    expect(await exported({ on_amazon: 'false' }, [ids.saw, ids.drill])).toEqual(['saw'])
    // The same in the list of another channel: what is on Google and not on Amazon yet.
    expect(await shown('flipkart', { on_amazon: 'false', on_gmc: 'true' })).toEqual(['saw'])
  })

  it('tells how many options are listed, and lists the products that are left out', async () => {
    await choice.setListed('flipkart', { productIds: [ids.saw] }, false, actor)
    await choice.setListed('flipkart', { units: [{ productId: ids.gloves, variantId: ids.l }] }, false, actor)
    expect(await shown('flipkart', { listed: 'false' })).toEqual(['saw'])
    expect(await shown('flipkart', { listed: 'true' })).toEqual(['drill', 'gloves', 'off'])
    const { rows } = await list.channelProducts('flipkart', query('flipkart', { listed: 'true' }), { sort: 'name', dir: 'asc', page: 1, pageSize: 10 })
    expect(rows[1]).toMatchObject({ options: 3, listed: 2, price: 40, price_to: 60, stock: 6 })
    expect(rows[0]).toMatchObject({ options: 0, listed: 1, price: 900, price_to: null, image: 'https://cdn.test/drill-s.jpg', category: `tools-${tag}` })
    const one = await list.channelProduct('flipkart', ids.gloves)
    expect(one!.units.map(u => [u.option, u.listed])).toEqual([['s', true], ['m', true], ['l', false]])
    expect(await list.channelProduct('flipkart', ids.tools)).toBeNull()
  })

  it('a marketplace: live, sent, refused with its words, and still on sale after it was taken off', async () => {
    const listing = (productId: string, variantId: string | null, status: string, issues: string[] = []) =>
      db.query(`INSERT INTO marketplace_listings (channel, product_id, variant_id, marketplace_sku, status, issues) VALUES ('flipkart', $1, $2, $3, $4, $5::jsonb)`, [
        productId,
        variantId,
        `FK-${status}-${variantId ?? productId}-${tag}`,
        status,
        JSON.stringify(issues),
      ])
    await listing(ids.drill, null, 'live')
    await listing(ids.gloves, ids.s, 'submitted')
    await listing(ids.gloves, ids.m, 'rejected', ['The picture has a logo on it'])
    await listing(ids.saw, null, 'mapped')
    const gloves = (await list.channelProduct('flipkart', ids.gloves))!
    expect(gloves.product).toMatchObject({ states: { sent: 1, problem: 1, blocked: 1 }, reason: 'The picture has a logo on it' })
    expect(await shown('flipkart', { state: 'live' })).toEqual(['drill'])
    expect(await shown('flipkart', { state: 'live|problem' })).toEqual(['drill', 'gloves'])
    // Matched with a listing: live once the marketplace took stock for it.
    expect(await shown('flipkart', { state: 'sent' })).toEqual(['gloves', 'saw'])
    await db.query(`INSERT INTO marketplace_inventory_state (channel, marketplace_sku, warehouse_id, pushed_qty, pushed_at) VALUES ('flipkart', $1, '', 7, now())`, [`FK-mapped-${ids.saw}-${tag}`])
    expect(await shown('flipkart', { state: 'live' })).toEqual(['drill', 'saw'])
    // What isn't there yet: the third option and the product that is switched off.
    expect(await shown('flipkart', { state: 'not_sent|blocked' })).toEqual(['gloves', 'off'])

    await choice.setListed('flipkart', { productIds: [ids.saw] }, false, actor)
    expect((await list.channelProduct('flipkart', ids.saw))!.product).toMatchObject({ listed: 0, states: {}, still: 1 })
    await db.query(`UPDATE marketplace_inventory_state SET pushed_qty = 0 WHERE marketplace_sku = $1`, [`FK-mapped-${ids.saw}-${tag}`])
    expect((await list.channelProduct('flipkart', ids.saw))!.product.still).toBe(0)
  })

  it('Amazon: by the SKU, with what Amazon stores and ships itself', async () => {
    const status = (name: string, state: string, channel: string, issues: unknown[] = []) =>
      db.query(`INSERT INTO amazon_listing_status (sku, status, summaries, issues) VALUES ($1, $2, $3::jsonb, $4::jsonb)`, [sku(name), state, JSON.stringify([{ fulfillmentChannel: channel }]), JSON.stringify(issues)])
    await status('drill', 'approved', 'AMAZON')
    await status('s', 'disapproved', 'DEFAULT', [{ severity: 'WARNING', message: 'Add a size' }, { severity: 'ERROR', message: 'The price is missing' }])
    await status('m', 'pending', 'DEFAULT')
    expect(await shown('amazon', { state: 'live' })).toEqual(['drill'])
    const gloves = (await list.channelProduct('amazon', ids.gloves))!
    expect(gloves.units.map(u => u.state)).toEqual(['problem', 'sent', 'blocked'])
    // Amazon has a remark and sells it all the same.
    await db.query(`UPDATE amazon_listing_status SET summaries = '[{"fulfillmentChannel": "DEFAULT", "status": ["BUYABLE"]}]' WHERE sku = $1`, [sku('m')])
    expect((await list.channelProduct('amazon', ids.gloves))!.units[1].state).toBe('live')
    expect(gloves.product.reason).toBe('The price is missing')

    const target = await list.filterTarget('amazon', query('amazon'))
    expect(await list.onSaleThere('amazon', target)).toEqual({ products: 4, there: 2, theirs: 1 })
    expect(await list.onSaleThere('amazon', { productIds: [ids.saw] })).toEqual({ products: 1, there: 0, theirs: 0 })
    await choice.setListed('amazon', target, false, actor)
    expect(await shown('amazon', { listed: 'true' })).toEqual([])
    // Its stock there can't be set to 0, so it stays on sale.
    await db.query(`INSERT INTO amazon_inventory_state (sku, pushed_qty) VALUES ($1, 0), ($2, 0)`, [sku('s'), sku('m')])
    expect((await list.channelProduct('amazon', ids.drill))!.product).toMatchObject({ still: 1, theirs: 1, kept: 1 })
    expect((await list.channelProduct('amazon', ids.gloves))!.product).toMatchObject({ still: 0, theirs: 0, kept: 0 })

    // One option is Amazon's to ship and listed; the other one is off, and its stock is ours to set.
    await db.query(`UPDATE amazon_listing_status SET summaries = '[{"fulfillmentChannel": "AMAZON"}]' WHERE sku = $1`, [sku('m')])
    await db.query(`DELETE FROM amazon_inventory_state WHERE sku = $1`, [sku('s')])
    await choice.setListed('amazon', { units: [{ productId: ids.gloves, variantId: ids.m }] }, true, actor)
    expect((await list.channelProduct('amazon', ids.gloves))!.product).toMatchObject({ still: 1, theirs: 1, kept: 0 })
    expect(await list.onSaleThere('amazon', { productIds: [ids.gloves, ids.drill] })).toEqual({ products: 2, there: 1, theirs: 1 })
  })

  it('goes on with the products picked by a filter that the first choice took them out of', async () => {
    await choice.setListed('amazon', { productIds: [ids.saw, ids.drill] }, false, actor)
    const notOnAmazon = (channel: ProductChannel, moved?: { channel: ProductChannel; batch: string }[]) => list.filterTarget(channel, query(channel, { on_amazon: 'false' }), moved)
    const on = (await choice.setListed('amazon', await notOnAmazon('amazon'), true, actor)).result!
    expect(on).toMatchObject({ chosen: 2, changed: 2 })
    expect(await list.targetIds(await notOnAmazon('flipkart'))).toEqual([])
    const moved = [{ channel: 'amazon' as const, batch: on.batch }]
    // The same choice again changes nothing, and the first one still names them.
    expect((await choice.setListed('amazon', await notOnAmazon('amazon', moved), true, actor)).result).toMatchObject({ chosen: 2, changed: 0 })
    expect(await list.onSaleThere('flipkart', await notOnAmazon('flipkart', moved))).toMatchObject({ products: 2 })
    expect((await choice.setListed('flipkart', await notOnAmazon('flipkart', moved), false, actor)).result).toMatchObject({ chosen: 2, changed: 2 })
    expect(await shown('flipkart', { listed: 'false' })).toEqual(['drill', 'saw'])
  })

  it('Google: what can go and what cannot, each its own filter, and the numbers of the cards', async () => {
    await db.query(`INSERT INTO merchant_gmc_status (offer_id, status, item_issues) VALUES ($1, 'disapproved', $2::jsonb)`, [
      sku('saw'),
      JSON.stringify([{ servability: 'unaffected', description: 'No GTIN' }, { servability: 'disapproved', description: 'The page does not open' }]),
    ])
    expect((await list.channelProduct('gmc', ids.saw))!.product.reason).toBe('The page does not open')
    expect((await list.channelProduct('gmc', ids.drill))!.product.states).toEqual({ not_sent: 1 })
    expect((await list.channelProduct('gmc', ids.off))!.product).toMatchObject({ states: { blocked: 1 }, reason: 'Missing product image' })
    expect(await shown('gmc', { state: 'not_sent' })).toEqual(['drill'])
    expect(await shown('gmc', { state: 'blocked' })).toEqual(['gloves', 'off'])
    expect(await shown('gmc', { state: 'problem|blocked' })).toEqual(['gloves', 'off', 'saw'])

    const before = await list.productsSummary('gmc')
    await choice.setListed('gmc', { productIds: [ids.saw, ids.drill] }, false, actor)
    const after = await list.productsSummary('gmc')
    expect([before.products - after.products, before.chosen - after.chosen, before.problem - after.problem, before.waiting - after.waiting]).toEqual([0, 2, 1, 1])
    expect(after.rule).toBe('list')
  })

  it('exports the choice and the state beside the product', async () => {
    await choice.setListed('flipkart', { units: [{ productId: ids.gloves, variantId: ids.l }] }, false, actor)
    const { rows, count } = await run.listRows(entities.channelProductsEntity('flipkart'), query('flipkart', { state: 'problem' }), 10)
    expect(count).toBe(1)
    expect(rows[0]).toMatchObject({ name: `gloves ${tag}`, listed: true, units: 3, units_listed: 2, state: 'Sent, Problem', problem: 'The picture has a logo on it' })
    const meta = await run.listRows(entities.channelProductsEntity('meta_ads'), query('meta_ads'), 10)
    expect(meta.rows).toHaveLength(4)
    expect(meta.rows[0]).not.toHaveProperty('state')
  })
})
