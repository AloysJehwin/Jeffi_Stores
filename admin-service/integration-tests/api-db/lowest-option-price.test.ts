// @vitest-environment node
//
// DB-backed (jeffi_test): staff see a product with options at its lowest option's price, "From …" where they differ, and
// never what its own row still holds: the scanner, the mails' picker, the brochure, the Team hub, a social post, the product
// list and the dashboard. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { exportQuery, normalizeQuery } from '@jeffi/list-filters'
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
    queryCount: async (sql: string, params?: unknown[]) =>
      tx.client ? Number(Object.values((await rows(tx.client, sql, params))[0] ?? { n: 0 })[0]) : real.queryCount(sql, params),
  }
})
const drawn = vi.hoisted(() => [] as Array<{ slug: string; displayPrice: number; originalPrice: number | null }>)
vi.mock('@/lib/social/card', () => ({ renderProductCard: async ({ product }: any) => (drawn.push(product), Buffer.from('png')) }))
vi.mock('@/lib/shared/rag', () => ({ findSimilarProductIds: async () => [] }))
vi.mock('@/lib/catalog/brand', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/catalog/brand')>()),
  currentBrandNameAsync: async () => 'Shop',
  storeBaseUrlAsync: async () => 'https://shop.example',
}))
const scopes = ['products:read', 'inventory:read', 'quick_scan:write', 'mailer:write']
vi.mock('@/lib/auth/jwt', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/auth/jwt')>()),
  authenticateAdmin: async () => ({ adminId: 'price-admin', role: 'manager', scopes }),
}))

describe.skipIf(!API_DB_ENABLED)("a product with options at its lowest option's price, for the staff (real DB)", () => {
  let c: PoolClient
  let category = ''
  let ids: Record<string, string> = {}
  const tag = uniqueSuffix()
  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows
  const id = async (text: string, params: unknown[]) => (await sql(`${text} RETURNING id`, params))[0].id as string
  const short = (name: string) => name.replace(`-${tag}`, '')

  /** [price, MRP, stock] */
  type Figures = [price: number | null, mrp: number | null, stock: number]
  const product = (name: string, [price, mrp, stock]: Figures, options: boolean) =>
    id(
      `INSERT INTO products (name, slug, sku, base_price, price_ex_gst, mrp, inventory_quantity, has_variants, category_id, is_active, is_featured)
       VALUES ($1, $1, $1, $2::numeric, ROUND($2::numeric / 1.18, 2), $3, $4, $5, $6, true, true)`,
      [`${name}-${tag}`, price, mrp, stock, options, category]
    )
  const option = (of: string, name: string, [price, mrp, stock]: Figures, active = true) =>
    id(`INSERT INTO product_variants (product_id, sku, variant_name, price, mrp, inventory_quantity, is_active) VALUES ($1, $2, $2, $3, $4, $5, $6)`, [
      ids[of], `${name}-${tag}`, price, mrp, stock, active,
    ])
  const subOption = (of: string, variant: string, name: string, [price, mrp, stock]: Figures) =>
    id(`INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, mrp, inventory_quantity) VALUES ($1, $2, $3, $3, $4, $5, $6)`, [
      ids[of], variant, `${name}-${tag}`, price, mrp, stock,
    ])

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
    category = await id(`INSERT INTO categories (name, slug) VALUES ($1, $1)`, [`shelf-${tag}`])
    ids = {}
    ids.mug = await product('mug', [0, null, 8], true)
    await option('mug', 'red', [120, 150, 5])
    await option('mug', 'blue', [100, 140, 3])
    await option('mug', 'gone', [50, 60, 9], false)
    // Its own price and that of the option are from before it was sold by the pack size.
    ids.tea = await product('tea', [999, 1100, 6], true)
    const loose = await option('tea', 'loose', [40, null, 50])
    await subOption('tea', loose, 'half', [75, 90, 2])
    await subOption('tea', loose, 'quarter', [60, 80, 4])
    ids.pin = await product('pin', [0, null, 20], true)
    for (const name of ['round', 'square']) await option('pin', name, [30, null, 10])
    // Its options were switched off; their rows are still there.
    ids.cup = await product('cup', [25, 40, 8], false)
    await option('cup', 'old', [5, 6, 0])
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  // [price, "From …", MRP]
  const SAID = { mug: [100, true, 140], tea: [60, true, 80], pin: [30, false, null], cup: [25, false, 40] }
  // The cup by the six, as the shop then sells it: 6 × 25, instead of 6 × 40.
  const BY_THE_SIX = { ...SAID, cup: [150, false, 240] }
  const sellBySix = (of: string) => sql(`INSERT INTO product_units (product_id, unit, factor, dimension, is_base) VALUES ($1, 'six', 6, 'count', true)`, [ids[of]])
  const num = (v: unknown) => (v == null || Number(v) === 0 ? null : Number(v))
  const each = async (said: (name: string, productId: string) => Promise<unknown>) => {
    const out: Record<string, unknown> = {}
    for (const [name, productId] of Object.entries(ids)) out[name] = await said(name, productId)
    return out
  }

  it("the scanner's three lookups", async () => {
    const { GET: scanned } = await import('@admin/app/api/(admin)/admin/scan/product/route')
    const { GET: bySku } = await import('@admin/app/api/(admin)/admin/products/by-sku/route')
    const { POST: resolve } = await import('@admin/app/api/(admin)/admin/scan/resolve/route')
    const at = 'http://localhost/api/admin'
    const of = (p: any) => [num(p.base_price), p.price_varies, num(p.mrp)]
    expect(await each(async (_, pid) => of((await (await scanned(await apiRequest('GET', `${at}/scan/product?pid=${pid}`))).json()).product))).toEqual(SAID)
    expect(await each(async name => of((await (await scanned(await apiRequest('GET', `${at}/scan/product?sku=${name}-${tag}`))).json()).product))).toEqual(SAID)
    expect(await each(async name => of((await (await bySku(await apiRequest('GET', `${at}/products/by-sku?q=${name}-${tag}`))).json()).item))).toEqual(SAID)
    const lines = await each(async name => {
      const { item } = await (await resolve(await apiRequest('POST', `${at}/scan/resolve`, { body: { code: `${name}-${tag}` } }))).json()
      return [...of(item), num(item.price_ex_gst)]
    })
    // Its own price without tax belongs to its own price, so only a product without options has one.
    expect(lines).toEqual({ mug: [...SAID.mug, null], tea: [...SAID.tea, null], pin: [...SAID.pin, null], cup: [...SAID.cup, 21.19] })
  })

  it("the mails' product picker, searching or with the featured ones", async () => {
    const { GET } = await import('@admin/app/api/(admin)/admin/mailer/products/route')
    const find = async (qs: string) => (await (await GET(await apiRequest('GET', `http://localhost/api/admin/mailer/products?${qs}`))).json()).items as any[]
    const of = (p: any) => [p.amount, !!p.from, num(p.mrp?.replace(',', ''))]
    expect(await each(async name => (await find(`q=${name}-${tag}`)).map(of))).toEqual(Object.fromEntries(Object.entries(SAID).map(([k, v]) => [k, [v]])))
    // One sold by the pack at the pack's price, named.
    await sellBySix('cup')
    expect((await find(`q=cup-${tag}`)).map(p => [...of(p), p.price, p.pack])).toEqual([[150, false, 240, '150', 'six']])
    // An option's own SKU finds its product.
    expect((await find(`q=quarter-${tag}`)).map(p => [short(p.name), p.price])).toEqual([['tea', '60']])
    await sql('UPDATE products SET is_featured = false WHERE id <> ALL($1::uuid[])', [Object.values(ids)])
    expect(Object.fromEntries((await find('featured=1')).map(p => [short(p.name), of(p)]))).toEqual(BY_THE_SIX)
    expect(await find('q=m')).toEqual([])
  })

  it('the brochure and the Team hub', async () => {
    const { getBrochureProductsByIds } = await import('@/lib/queries/brochure')
    const printed = await getBrochureProductsByIds(Object.values(ids))
    expect(Object.fromEntries(printed.map(p => [short(p.name), [num(p.base_price), p.price_varies, num(p.mrp)]]))).toEqual(SAID)
    await sellBySix('cup')
    const [cup] = await getBrochureProductsByIds([ids.cup])
    expect([num(cup.base_price), cup.sold_pack, num(cup.mrp)]).toEqual([150, 'six', 240])

    const { resolveRecords } = await import('@/lib/team-hub/records')
    const cards = await resolveRecords({ id: 'price-admin', role: 'manager', scopes }, Object.values(ids).map(i => ({ kind: 'product' as const, id: i })))
    expect(Object.fromEntries(cards.map(r => [short(r.title!), [r.price, r.from]]))).toEqual({ mug: [100, true], tea: [60, true], pin: [30, false], cup: [25, false] })
  })

  it("the chat: the AI's matches, the picker's options and a message say what the shop asks", async () => {
    const { matchOne } = await import('@/lib/support/wa-ai/catalog-match')
    const { withStock } = await import('@/lib/whatsapp/stock-alerts')
    const { loadMatch } = await import('@/lib/support/inbox/catalog')
    const { variantMatch } = await import('@/components/admin/whatsapp/app/thread/picker/types')
    const { askedPrice } = await import('@/lib/catalog/asked-price')
    await sellBySix('cup')
    await sellBySix('mug')
    const words = (m: any) => askedPrice(m.asked, n => `₹${n}`)
    const matched = await each(async name => Object.fromEntries((await matchOne({ text: `${name}-${tag}`, name: `${name}-${tag}`, specs: {} }, '')).map(m => [short(m.name.split(' ').at(-1)!), [words(m), m.price]])))
    // Each option by the six; loose tea at its cheapest size; the cup without the options that were switched off.
    const said = { mug: { red: ['₹720 / six', 120], blue: ['₹600 / six', 100] }, tea: { loose: ['From ₹60', 40] }, pin: { round: ['₹30', 30], square: ['₹30', 30] }, cup: { cup: ['₹150 / six', 25] } }
    expect(matched).toEqual(said)

    const chat = await each(async (name, productId) => {
      const [picked] = await withStock([(await loadMatch(productId))!])
      const options = picked.variants.map(v => variantMatch(picked, v))
      const sent = await Promise.all(options.map(o => loadMatch(productId, o.variantId)))
      expect(sent.map(m => words(m))).toEqual(options.map(o => words(o)))
      return Object.fromEntries(options.length ? picked.variants.map((v, i) => [short(v.name), [words(options[i]), options[i].price]]) : [[name, [words(picked), picked.price]]])
    })
    expect(chat).toEqual(said)
    const [old] = await sql('SELECT id::text FROM product_variants WHERE product_id = $1', [ids.cup])
    expect(await loadMatch(ids.cup, old.id as string)).toBeNull()
  })

  it("a social post: its composer's price, and the shop card's price and MRP in its picture", async () => {
    const { GET: ofProduct } = await import('@admin/app/api/(admin)/admin/products/[id]/ad-image/route')
    const { getProduct } = await import('@/lib/queries/catalog')
    await sellBySix('cup')
    const composed = await each(async (_, productId) => {
      const p = await getProduct(productId)
      return [num(p.sold_price), p.price_varies, p.sold_pack]
    })
    expect(composed).toEqual({ mug: [100, true, null], tea: [60, true, null], pin: [30, false, null], cup: [150, false, 'six'] })
    drawn.length = 0
    for (const productId of Object.values(ids)) await ofProduct(await apiRequest('GET', 'http://localhost/x'), { params: Promise.resolve({ id: productId }) })
    expect(Object.fromEntries(drawn.map(p => [short(p.slug), [p.displayPrice, p.originalPrice]]))).toEqual({ mug: [100, 140], tea: [60, 80], pin: [30, null], cup: [150, 240] })
  })

  it('the product list: its order, its price and MRP filters, its export', async () => {
    const { getFilteredProducts } = await import('@/lib/queries/catalog')
    const { PRODUCTS_ENTITY } = await import('@/lib/filters/entities/products')
    const list = async (filters: Record<string, unknown>) => (await getFilteredProducts({ category_id: category, ...filters })).products.map((p: any) => short(p.name))
    expect(await list({ sort: 'price', dir: 'asc' })).toEqual(['cup', 'pin', 'tea', 'mug'])
    expect(await list({ sort: 'price', dir: 'desc' })).toEqual(['mug', 'tea', 'pin', 'cup'])
    expect(await list({ sort: 'price', dir: 'asc', attributes: { price_min: '30', price_max: '60' } })).toEqual(['pin', 'tea'])
    expect(await list({ sort: 'price', dir: 'asc', attributes: { mrp_min: '100', mrp_max: '200' } })).toEqual(['mug'])

    const q = exportQuery(PRODUCTS_ENTITY, normalizeQuery(PRODUCTS_ENTITY, new URLSearchParams()), { limit: 10, ids: Object.values(ids) })!
    expect(Object.fromEntries((await sql(q.sql, q.params)).map(r => [short(r.name as string), [num(r.price), num(r.mrp)]]))).toEqual({
      mug: [100, 140], tea: [60, 80], pin: [30, null], cup: [25, 40],
    })
  })

  it('the dashboard: the average price, the stock at its selling prices and the dearest products', async () => {
    const { checkQuery, runQuery } = await import('@/lib/dashboards/run')
    const asked = checkQuery(
      { series: [{ measure: 'products.avg_price' }, { measure: 'products.stock_value_price' }], filters: [{ dim: 'category', op: 'is', values: [category] }] },
      { role: 'manager', scopes }
    )
    const figures = (await runQuery(asked, async (text, values) => sql(text, values))).series.map(s => s.total)
    // (100 + 60 + 30 + 25) / 4, and 5 × 120 + 3 × 100, 2 × 75 + 4 × 60, 20 × 30, 8 × 25.
    expect(figures).toEqual([53.75, 900 + 390 + 600 + 200])

    await sql('UPDATE product_variants SET price = price * 90000 WHERE product_id = $1 AND is_active', [ids.mug])
    const { getProductBreakdowns } = await import('@/lib/queries/analytics')
    const [dearest] = (await getProductBreakdowns()).byInventoryValue
    expect([short(dearest.label), dearest.value]).toEqual(['mug', 9_000_000])
  })
})
