// @vitest-environment node
//
// DB-backed (jeffi_test): where a sales channel's stock number comes from. With stock validation on it is the inventory,
// for every channel; with it off each channel has its own, which its own orders lower and a cancel gives back.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const sent = vi.hoisted(() => [] as [string, number][])
const slow = vi.hoisted(() => ({ left: 0 }))
vi.mock('@/lib/amazon/client', async importOriginal => ({
  ...(await importOriginal<object>()),
  AMAZON_PUSH_DISABLED: false,
  patchListingsItem: async (sku: string, _type: string, patches: any[]) => {
    if (slow.left-- > 0) throw Object.assign(new Error('QuotaExceeded'), { status: 429, retryAfter: '1' })
    // merge keeps the handling time the SKU has on Amazon.
    if (patches[0].op === 'merge' && patches[0].value[0].fulfillment_channel_code === 'DEFAULT') sent.push([sku, patches[0].value[0].quantity])
    return { status: 'ACCEPTED', issues: [] }
  },
}))

describe.skipIf(!API_DB_ENABLED)('a sales channel and its stock numbers (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let stock: typeof import('@/lib/marketplace/stock')
  let amazon: typeof import('@/lib/amazon/stock')
  let own: typeof import('@/lib/channels/channel-stock')
  let orders: typeof import('@/lib/marketplace/upsert')
  let list: typeof import('@/lib/channels/product-list')
  let controls: typeof import('@/lib/catalog/site-controls')
  const tag = uniqueSuffix()
  const actor = { adminId: null, email: 'own-stock@jeffi.test' }
  const ids = { plain: '', family: '', size: '', sub: '' }
  const sku = (name: string) => `own-${name}-${tag}`

  const id = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id::text`, params))!.id
  const validation = async (on: boolean) => {
    await db.query(`INSERT INTO site_settings (key, value) VALUES ('feature_inventory_validation_enabled', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [String(on)])
    controls.invalidateSiteControlsCache()
  }
  const goes = async (channel: 'ajio' | 'flipkart' | 'myntra') =>
    Object.fromEntries(stock.planPush(await stock.marketStockRows(channel, ''), 0).filter(p => p.row.sku.endsWith(tag)).map(p => [p.row.sku.split('-')[1], p.qty]))
  const type = async (channel: 'ajio' | 'flipkart' | 'amazon', n: number, target: any = { productIds: [ids.plain] }) => own.setChannelStock(channel, target, n, actor)
  const inventory = async () => Number((await db.queryOne<{ q: string }>(`SELECT inventory_quantity AS q FROM products WHERE id = $1`, [ids.plain]))!.q)
  const order = (channel: 'ajio' | 'flipkart' | 'myntra', no: string, status: any, quantity: number, name = 'plain') =>
    orders.upsertMarketplaceOrder({
      channel,
      externalOrderId: `${no}-${tag}`,
      status,
      rawStatus: status,
      placedAt: new Date(Date.now() + 1000).toISOString(),
      eventAt: new Date().toISOString(),
      logistics: 'marketplace',
      currency: 'INR',
      lines: [{ lineId: `${no}-1`, sku: sku(name), title: name, quantity, unitPrice: 100 }],
    } as any)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    stock = await import('@/lib/marketplace/stock')
    amazon = await import('@/lib/amazon/stock')
    own = await import('@/lib/channels/channel-stock')
    orders = await import('@/lib/marketplace/upsert')
    list = await import('@/lib/channels/product-list')
    controls = await import('@/lib/catalog/site-controls')
    ids.plain = await id(`INSERT INTO products (sku, name, slug, base_price, inventory_quantity) VALUES ($1, $1, $1, 100, 7)`, [sku('plain')])
    ids.family = await id(`INSERT INTO products (sku, name, slug, base_price, has_variants) VALUES ($1, $1, $1, 100, true)`, [sku('family')])
    ids.size = await id(`INSERT INTO product_variants (product_id, sku, variant_name, price, inventory_quantity) VALUES ($1, $2, 'L', 100, 0)`, [ids.family, sku('size')])
    ids.sub = await id(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, inventory_quantity) VALUES ($1, $2, $3, 'Red', 100, 4)`, [ids.family, ids.size, sku('sub')])
    for (const channel of ['ajio', 'flipkart', 'myntra'])
      await db.query(
        `INSERT INTO marketplace_listings (channel, product_id, variant_id, sub_variant_id, marketplace_sku, status)
         VALUES ($1, $2, NULL, NULL, $3, 'live'), ($1, $4, $5, $6, $7, 'live')`,
        [channel, ids.plain, sku('plain'), ids.family, ids.size, ids.sub, sku('sub')]
      )
    for (const s of ['plain', 'sub'])
      await db.query(`INSERT INTO amazon_listing_status (sku, title, status, summaries) VALUES ($1, $1, 'live', $2::jsonb)`, [sku(s), JSON.stringify([{ productType: 'TOOLS', fulfillmentChannel: 'DEFAULT' }])])
    await validation(true)
  })

  afterAll(async () => {
    const own = `SELECT order_id FROM marketplace_orders WHERE external_order_id LIKE '%-' || $1`
    const gone = (await db.queryMany<{ order_id: string }>(own, [tag])).map(r => r.order_id)
    await db.query(`DELETE FROM marketplace_orders WHERE external_order_id LIKE '%-' || $1`, [tag])
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [gone])
    await db.query(`DELETE FROM amazon_listing_status WHERE sku LIKE '%-' || $1`, [tag])
    await db.query(`DELETE FROM amazon_inventory_state WHERE sku LIKE '%-' || $1`, [tag])
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [[ids.plain, ids.family]])
    await db.query(`DELETE FROM site_settings WHERE key = 'feature_inventory_validation_enabled'`)
    await endPool()
  })

  it('follows the inventory while stock validation is on, and takes no typed number', async () => {
    expect([await goes('ajio'), await goes('flipkart')]).toEqual([{ plain: 7, sub: 4 }, { plain: 7, sub: 4 }])
    expect((await type('ajio', 50)).ok).toBe(false)
    expect(Object.fromEntries(await amazon.listingQuantities([sku('plain'), sku('sub')]))).toEqual({ [sku('plain')]: 7, [sku('sub')]: 4 })
  })

  it('starts each channel with its number of today and keeps it there', async () => {
    await validation(false)
    expect(await goes('ajio')).toEqual({ plain: 7, sub: 4 })
    await db.query(`UPDATE products SET inventory_quantity = 90 WHERE id = $1`, [ids.plain])
    expect(await goes('ajio')).toEqual({ plain: 7, sub: 4 })
    await db.query(`UPDATE products SET inventory_quantity = 7 WHERE id = $1`, [ids.plain])
  })

  it('takes a typed number for one channel, and for one size of a product', async () => {
    expect((await type('ajio', 30)).result).toEqual({ saved: 1, products: 1 })
    expect((await type('ajio', 12, { units: [{ productId: ids.family, variantId: ids.size, subVariantId: ids.sub }] })).ok).toBe(true)
    expect([await goes('ajio'), await goes('flipkart')]).toEqual([{ plain: 30, sub: 12 }, { plain: 7, sub: 4 }])
  })

  it("is lowered by the channel's own orders and gets cancelled units back; the inventory stays", async () => {
    const o = await order('ajio', 'A', 'accepted', 2)
    expect([o.stock, o.stockState]).toEqual(['none', 'none'])
    await order('ajio', 'A', 'accepted', 2)
    expect([await goes('ajio'), (await goes('flipkart')).plain, await inventory()]).toEqual([{ plain: 28, sub: 12 }, 7, 7])
    await order('ajio', 'A', 'cancelled', 2)
    expect([(await goes('ajio')).plain, await inventory()]).toEqual([30, 7])
  })

  it('counts from the last typed number, and adds the orders Myntra still counts itself', async () => {
    await order('ajio', 'B', 'accepted', 5)
    expect((await goes('ajio')).plain).toBe(25)
    await db.query(`UPDATE marketplace_orders SET placed_at = now() - interval '1 minute' WHERE external_order_id = $1`, [`B-${tag}`])
    await type('ajio', 40)
    expect((await goes('ajio')).plain).toBe(40)
    await order('ajio', 'B', 'cancelled', 5)
    await goes('myntra')
    await order('myntra', 'M', 'accepted', 3)
    expect((await goes('myntra')).plain).toBe(7)
    await order('myntra', 'M', 'packed', 3)
    expect((await goes('myntra')).plain).toBe(4)
    await order('myntra', 'M', 'cancelled', 3)
  })

  it("doesn't go by the shop's label, only by what is switched off", async () => {
    await db.query(`UPDATE products SET stock_status = 'Out of Stock' WHERE id = $1`, [ids.plain])
    expect((await goes('ajio')).plain).toBe(40)
    await db.query(`UPDATE products SET is_active = false WHERE id = $1`, [ids.plain])
    expect((await goes('ajio')).plain).toBe(0)
    await db.query(`UPDATE products SET is_active = true, stock_status = 'In Stock' WHERE id = $1`, [ids.plain])
  })

  it('sends Amazon only what was typed for it while its stock push is off', async () => {
    expect(await amazon.stockOn()).toBe(false)
    await type('amazon', 15, { units: [{ productId: ids.family, variantId: ids.size }] })
    expect(await amazon.stockOn()).toBe(true)
    await amazon.pushAmazonStock([ids.plain, ids.family])
    expect(sent).toEqual([[sku('sub'), 15]])
    await amazon.pushAmazonStock([ids.plain, ids.family])
    expect(sent).toHaveLength(1)
    // Amazon asks to slow down: the number goes a moment later, not with the next run.
    slow.left = 1
    await type('amazon', 16, { units: [{ productId: ids.family, variantId: ids.size }] })
    await amazon.pushAmazonStock([ids.family])
    expect(sent.at(-1)).toEqual([sku('sub'), 16])
    await type('amazon', 15, { units: [{ productId: ids.family, variantId: ids.size }] })
    expect((await amazon.listingQuantities([sku('sub')])).get(sku('sub'))).toBe(15)
  })

  it('shows each size with its number in the list of products', async () => {
    const family = (await list.channelProduct('amazon', ids.family))!
    expect([family.product.listed_stock, family.units.map(u => [u.sub_option, u.stock, u.listed_stock])]).toEqual([15, [['Red', 4, 15]]])
    expect((await list.channelProduct('ajio', ids.plain))!.product.listed_stock).toBe(40)
    expect((await list.channelProduct('gmc', ids.plain))!.product.listed_stock).toBeNull()
    expect((await list.productsSummary('ajio')).stock).toBe('own')
  })

  it('goes back to the inventory when validation is switched on, without taking what shipped before', async () => {
    await order('flipkart', 'F', 'shipped', 2)
    await order('ajio', 'C', 'accepted', 1)
    await validation(true)
    // What is sold and hasn't shipped is still held back from every channel.
    expect([await goes('ajio'), (await list.channelProduct('ajio', ids.plain))!.product.listed_stock]).toEqual([{ plain: 6, sub: 4 }, 6])
    const late = await order('flipkart', 'F', 'delivered', 2)
    expect([late.stock, await inventory()]).toEqual(['none', 7])
    const fresh = await order('flipkart', 'G', 'accepted', 2)
    expect([fresh.stock, fresh.stockState, await inventory()]).toEqual(['deduct', 'deducted', 5])
    await validation(false)
    expect((await goes('ajio')).plain).toBe(39)
  })
})
