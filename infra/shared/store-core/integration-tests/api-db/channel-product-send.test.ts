// @vitest-environment node
//
// DB-backed (jeffi_test): "Send now" on a channel's products. Exactly the products of a choice go there: what is listed
// goes up, what was taken off goes off sale, and the list says so at once.
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const h = vi.hoisted(() => ({
  creds: null as any,
  put: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  insert: vi.fn(),
  gone: vi.fn(),
  offers: [] as string[],
}))
vi.mock('@/lib/integrations/resolve', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/integrations/resolve')>()),
  resolveMarketplaceCreds: async () => h.creds,
}))
vi.mock('@/lib/amazon/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/amazon/client')>()),
  AMAZON_PUSH_DISABLED: false,
  amazonConfigured: async () => true,
  getSellerId: async () => 'SELLER-1',
  getMarketplaceId: async () => 'A21TJRUUN4KGV',
  matchAsin: async () => null,
  putListingsItem: h.put,
  patchListingsItem: h.patch,
  deleteListingsItem: h.del,
}))
vi.mock('@/lib/amazon/product-types', () => ({ requirementsAdvisor: () => async () => undefined, variationThemes: async () => null }))
vi.mock('@/lib/merchant/client', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/merchant/client')>()),
  GMC_PUSH_DISABLED: false,
  merchantConfigured: async () => true,
  resolveDataSource: async () => 'accounts/1/dataSources/9',
  insertProductInput: h.insert,
  deleteProductByOfferId: h.gone,
  listProducts: async () => ({ products: h.offers.map(offerId => ({ offerId })) }),
}))

const actor = { adminId: null, email: 'channel-send@jeffi.test' }

describe.skipIf(!API_DB_ENABLED)('sending a choice of products to a channel (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let choice: typeof import('@/lib/channels/product-choice')
  let list: typeof import('@/lib/channels/product-list')
  let send: typeof import('@/lib/channels/product-send')
  const tag = uniqueSuffix()
  const sku = (name: string) => `send-${name}-${tag}`
  const ids: Record<string, string> = {}
  const extra = { brand: '', category: '' }
  const state = async (channel: 'flipkart' | 'gmc' | 'amazon', name: string) => {
    const { listed, states, still } = (await list.channelProduct(channel, ids[name]))!.product
    return { listed, states, still }
  }
  const choose = async (channel: 'flipkart' | 'gmc' | 'amazon', names: string[], listed: boolean) => {
    const out = await choice.setListed(channel, { productIds: names.map(n => ids[n]) }, listed, actor)
    return choice.batchProducts(channel, out.result!.batch)
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    choice = await import('@/lib/channels/product-choice')
    list = await import('@/lib/channels/product-list')
    send = await import('@/lib/channels/product-send')
    // Everything the channels ask for, but the picture of one product.
    const [brand, category] = [
      await db.queryOne<{ id: string }>(
        `INSERT INTO brands (name, slug, country_of_origin, manufacturer_name, manufacturer_address, packer_name, packer_address)
         VALUES ($1::varchar, $1::varchar, 'IN', 'Acme Tools', '1 Mill Road, Pune 411001', 'Acme Tools', '1 Mill Road, Pune 411001') RETURNING id::text`,
        [`acme-${tag}`]
      ),
      await db.queryOne<{ id: string }>(`INSERT INTO categories (name, slug) VALUES ('Storage Boxes', $1) RETURNING id::text`, [`tools-${tag}`]),
    ]
    Object.assign(extra, { brand: brand!.id, category: category!.id })
    for (const c of ['flipkart', 'amazon'])
      await db.query(`INSERT INTO channel_brand_approvals (channel, brand_id, status, source, gtin_exempt) VALUES ($1, $2, 'approved', 'manual', true)`, [c, extra.brand])
    for (const [name, picture] of [['drill', true], ['saw', true], ['bare', false]] as const) {
      ids[name] = (await db.queryOne<{ id: string }>(
        `INSERT INTO products (sku, name, slug, base_price, mrp, inventory_quantity, description, hsn_code, gst_percentage, inventory_sync, weight_grams, brand_id, category_id)
         VALUES ($1::varchar, $2, $1::varchar, 900, 1000, 7, $3, '84672100', 18, true, 1500, $4, $5) RETURNING id::text`,
        [sku(name), `Steel ${name}`, `A steel ${name} for the workshop, with a lid, two handles and a lock.`, extra.brand, extra.category]
      ))!.id
      if (picture)
        await db.query(`INSERT INTO product_images (product_id, file_name, image_url, is_primary, width, height) VALUES ($1, 'a.jpg', $2, true, 1500, 1500)`, [ids[name], `https://cdn.test/${name}.jpg`])
    }
  })
  beforeEach(() => {
    h.creds = { mode: 'mock', fields: {} }
    h.offers = []
    h.put.mockReset().mockResolvedValue({ status: 'ACCEPTED' })
    h.patch.mockReset().mockResolvedValue({ status: 'ACCEPTED' })
    h.del.mockReset().mockResolvedValue(undefined)
    h.insert.mockReset().mockResolvedValue({})
    h.gone.mockReset().mockResolvedValue(undefined)
  })
  afterAll(async () => {
    await db.query(`DELETE FROM marketplace_inventory_state WHERE marketplace_sku LIKE $1`, [`send-%${tag}`])
    await db.query(`DELETE FROM amazon_inventory_state WHERE sku LIKE $1`, [`send-%${tag}`])
    await db.query(`DELETE FROM amazon_listing_status WHERE sku LIKE $1`, [`send-%${tag}`])
    await db.query(`DELETE FROM merchant_gmc_status WHERE offer_id LIKE $1`, [`send-%${tag}`])
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [Object.values(ids)])
    await db.query(`DELETE FROM brands WHERE id = $1`, [extra.brand])
    await db.query(`DELETE FROM categories WHERE id = $1`, [extra.category])
    await db.query(`DELETE FROM channel_change_log WHERE admin_email = $1`, [actor.email])
    await endPool()
  })

  it('a marketplace gets the products that are ready, and says why the others wait', async () => {
    const out = await send.sendNow('flipkart', [ids.drill, ids.bare], {}, actor)
    expect(out.problems).toEqual([])
    expect(out.result).toMatchObject({ sent: 1, off: 0, still: 0, problems: [{ sku: sku('bare') }] })
    expect(out.result!.problems[0].error).toBe('Flipkart needs at least one photo.')
    expect(await state('flipkart', 'drill')).toEqual({ listed: 1, states: { sent: 1 }, still: 0 })
    expect(await state('flipkart', 'saw')).toEqual({ listed: 1, states: { not_sent: 1 }, still: 0 })
    const row = await db.queryOne<{ summary: string; after: any }>(`SELECT summary, after FROM channel_change_log WHERE admin_email = $1 ORDER BY id DESC LIMIT 1`, [actor.email])
    expect(row).toMatchObject({ summary: '2 products sent to Flipkart', after: { products: 2, sent: 1, problems: 1 } })
  })

  it('what was taken off goes to stock 0 there', async () => {
    const batch = await choose('flipkart', ['drill', 'saw'], false)
    expect(batch.sort()).toEqual([ids.drill, ids.saw].sort())
    expect(await state('flipkart', 'drill')).toEqual({ listed: 0, states: {}, still: 1 })
    expect((await send.sendNow('flipkart', batch, {}, actor)).result).toMatchObject({ sent: 0, off: 1, still: 0, problems: [] })
    expect(await state('flipkart', 'drill')).toEqual({ listed: 0, states: {}, still: 0 })
  })

  it('without an account nothing is sent, and the answer says so', async () => {
    h.creds = null
    expect(await send.channelReach('flipkart')).toEqual({ connected: false, sends: false, takesOff: false })
    expect(await send.sendNow('flipkart', [ids.saw], {}, actor)).toMatchObject({ ok: false, problems: ['Connect the account first.'] })
    h.creds = { mode: 'live', fields: {} }
    expect(await send.channelReach('ajio')).toEqual({ connected: true, sends: false, takesOff: false })
    expect(await send.channelReach('myntra')).toEqual({ connected: true, sends: false, takesOff: true })
    expect(await send.channelReach('flipkart')).toEqual({ connected: true, sends: true, takesOff: true })
  })

  it('Google gets these products and no others, and loses what was taken off', async () => {
    h.offers = [sku('saw'), sku('drill'), 'someone-elses']
    await db.query(`INSERT INTO merchant_gmc_status (offer_id, status) VALUES ($1, 'approved')`, [sku('saw')])
    await choose('gmc', ['saw'], false)
    const out = await send.sendNow('gmc', [ids.drill, ids.saw, ids.bare], {}, actor)
    expect(out.result).toMatchObject({ sent: 1, off: 1, problems: [{ sku: sku('bare'), error: 'Missing product image' }] })
    expect(h.insert.mock.calls.map(c => c[0].offerId)).toEqual([sku('drill')])
    expect(h.gone.mock.calls.map(c => c[0])).toEqual([sku('saw')])
    expect(await state('gmc', 'drill')).toEqual({ listed: 1, states: { sent: 1 }, still: 0 })
    expect(await state('gmc', 'saw')).toEqual({ listed: 0, states: {}, still: 0 })
  })

  it('Amazon: sent, then off sale, then deleted there when that is wanted', async () => {
    expect((await send.sendNow('amazon', [ids.drill], {}, actor)).result).toMatchObject({ sent: 1, off: 0, problems: [] })
    expect(h.put.mock.calls.map(c => c[0])).toEqual([sku('drill')])
    expect(await state('amazon', 'drill')).toEqual({ listed: 1, states: { sent: 1 }, still: 0 })

    // Amazon has taken it: from here on its stock there is ours to set.
    await db.query(`UPDATE amazon_listing_status SET status = 'approved', summaries = '[{"productType": "TOOLS", "fulfillmentChannel": "DEFAULT"}]' WHERE sku = $1`, [sku('drill')])
    const batch = await choose('amazon', ['drill'], false)
    h.put.mockClear()
    expect((await send.sendNow('amazon', batch, {}, actor)).result).toMatchObject({ sent: 0, off: 1, still: 0, theirs: 0 })
    expect(h.put).not.toHaveBeenCalled()
    expect(h.patch.mock.calls.map(c => [c[0], c[2][0].value[0].quantity])).toEqual([[sku('drill'), 0]])
    expect(h.del).not.toHaveBeenCalled()

    expect((await send.sendNow('amazon', batch, { remove: true }, actor)).result).toMatchObject({ still: 0, problems: [] })
    expect(h.del.mock.calls.map(c => c[0])).toEqual([sku('drill')])
  })

  it('what Amazon stores and ships stays, and is counted', async () => {
    await db.query(`INSERT INTO amazon_listing_status (sku, status, summaries) VALUES ($1, 'approved', '[{"productType": "TOOLS", "fulfillmentChannel": "AMAZON"}]')`, [sku('saw')])
    const batch = await choose('amazon', ['saw'], false)
    expect((await send.sendNow('amazon', batch, { remove: true }, actor)).result).toMatchObject({ off: 0, still: 0, theirs: 1 })
    expect(h.del).not.toHaveBeenCalled()
    expect(h.patch).not.toHaveBeenCalled()
  })
})
