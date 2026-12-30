// @vitest-environment node
//
// DB-backed (jeffi_test): what a marketplace gets of the products the store lists there. What is off is not submitted
// or exported and gets stock 0; an option can go alone; linking a product to a listing that exists chooses it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('a marketplace and the products the store lists there (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let load: typeof import('@/lib/marketplace/catalog-load')
  let listings: typeof import('@/lib/marketplace/listings')
  let stock: typeof import('@/lib/marketplace/stock')
  let choice: typeof import('@/lib/channels/product-choice')
  const tag = uniqueSuffix()
  const actor = { adminId: null, email: 'market-choice@jeffi.test' }
  const ids = { plain: '', family: '', s: '', m: '', later: '' }
  const key = (p: string, v = '') => `${p}:${v}:`

  const id = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id::text`, params))!.id
  const product = (name: string) =>
    id(`INSERT INTO products (sku, name, slug, base_price, inventory_quantity) VALUES ($1, $1, $1, 100, 7)`, [`market-${name}-${tag}`])
  const option = (name: string) => id(`INSERT INTO product_variants (product_id, sku, variant_name, price, inventory_quantity) VALUES ($1, $2, $3, 100, 5)`, [ids.family, `market-${name}-${tag}`, name])
  const units = async (opts: { listed?: boolean } = {}) =>
    (await load.loadSellableUnits('ajio', { ...opts, productIds: [ids.plain, ids.family, ids.later].filter(Boolean), images: false })).map(u => [u.ourSku!.split('-')[1], u.listed])
  const want = async () =>
    Object.fromEntries(stock.planPush(await stock.marketStockRows('ajio', ''), 0).filter(p => p.row.sku.endsWith(tag)).map(p => [p.row.sku.split('-')[1], p.qty]))

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    load = await import('@/lib/marketplace/catalog-load')
    listings = await import('@/lib/marketplace/listings')
    stock = await import('@/lib/marketplace/stock')
    choice = await import('@/lib/channels/product-choice')
    ids.plain = await product('plain')
    ids.family = await product('family')
    ids.s = await option('s')
    ids.m = await option('m')
  })

  afterAll(async () => {
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [[ids.plain, ids.family, ids.later].filter(Boolean)])
    await db.query(`DELETE FROM site_settings WHERE key = 'ajio_new_products'`)
    await endPool()
  })

  it('takes everything as long as nobody chose', async () => {
    expect((await units()).sort()).toEqual([['m', true], ['plain', true], ['s', true]])
    await listings.saveListingMappings('ajio', [ids.plain + '::', key(ids.family, ids.s), key(ids.family, ids.m)].map((k, i) => ({ key: k, marketplaceSku: `A${i}-${['plain', 's', 'm'][i]}-${tag}`, styleId: null })))
    expect(await want()).toEqual({ plain: 7, s: 5, m: 5 })
    expect(await db.queryMany(`SELECT 1 FROM channel_products WHERE channel = 'ajio' AND product_id = $1`, [ids.plain])).toEqual([])
  })

  it('leaves out what is off, keeps one option that is on, and asks for stock 0', async () => {
    await choice.setListed('ajio', { productIds: [ids.plain, ids.family] }, false, actor)
    await choice.setListed('ajio', { units: [{ productId: ids.family, variantId: ids.m }] }, true, actor)
    expect((await units()).sort()).toEqual([['m', true], ['plain', false], ['s', false]])
    expect(await units({ listed: true })).toEqual([['m', true]])
    expect(await want()).toEqual({ plain: 0, s: 0, m: 5 })
  })

  it('submits only what the store lists', async () => {
    const adapter: any = { submitListings: async () => ({ taskId: `T-${tag}` }) }
    const out = await listings.submitUnits('ajio', adapter, null, [key(ids.plain), key(ids.family, ids.s)])
    expect(out).toEqual({ tasks: [], submitted: 0, skipped: [key(ids.plain), key(ids.family, ids.s)].map(k => ({ key: k, reason: 'Your store does not list it on AJIO' })).sort((a, b) => out.skipped.findIndex(s => s.key === a.key) - out.skipped.findIndex(s => s.key === b.key)) })
  })

  it('packs no pictures of what is off', async () => {
    const { imagesPack } = await import('@/lib/marketplace/catalog-routes')
    const { NextRequest } = await import('next/server')
    const res = await imagesPack(new NextRequest('https://acme.test/x', { method: 'POST', body: JSON.stringify({ keys: [key(ids.plain)] }) }), 'ajio', { email: actor.email } as any)
    expect([res.status, (await res.json()).error]).toEqual([400, 'None of the picked products are sellable units your store lists on AJIO.'])
  })

  it('a new product waits, unless somebody links it to a listing that is there already', async () => {
    await choice.setNewProductsRule('ajio', 'wait', actor)
    ids.later = await product('later')
    expect((await units()).find(u => u[0] === 'later')).toEqual(['later', false])
    await listings.saveListingMappings('ajio', [
      { key: key(ids.later), marketplaceSku: `A9-later-${tag}`, styleId: null },
      { key: key(ids.plain), marketplaceSku: `A0-plain-${tag}`, styleId: null },
    ])
    // What was taken off stays off.
    expect(await want()).toEqual({ plain: 0, s: 0, m: 5, later: 7 })
  })
})
