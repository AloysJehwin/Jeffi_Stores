// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): search engines, Google and Meta are told the price of the smallest amount that can be bought.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// The pages' cache() is React's for the server only.
vi.mock('react', async original => ({ ...(await original<typeof import('react')>()), cache: <T>(fn: T) => fn }))
vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: 'shop.test' }), cookies: async () => ({ get: () => undefined, getAll: () => [], has: () => false }) }))
vi.mock('@/lib/catalog/site-controls', async original => {
  const real = await original<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: true }) }
})
const google = vi.hoisted(() => ({ sent: [] as any[] }))
vi.mock('@/lib/merchant/client', () => ({
  GMC_PUSH_DISABLED: false,
  merchantConfigured: async () => true,
  insertProductInput: async (item: any) => void google.sent.push(item),
  resolveDataSource: async () => 'accounts/1/dataSources/1',
  listProducts: async () => [],
  deleteProductByOfferId: async () => {},
}))

const tag = uniqueSuffix()
const uid = (n: number) => `${tag.slice(0, 8)}-${tag.slice(8, 12)}-4000-9000-0000000000${String(n).padStart(2, '0')}`
const CATEGORY = uid(1)
// ₹23.60 a piece.
const BOXED = uid(11) // only by the box of 10
const MIXED = uid(12) // by the box, the piece is the other unit
const PLAIN = uid(13) // no units
const FIVES = uid(14) // only by the pack of 4, at least 5 packs
const LEAST = uid(15) // by the piece, at least 10
const REDUCED = uid(16) // only by the box of 10, ₹24.00 a piece in the 30 days before
const HALF = uid(17) // options: ₹23.60 a piece but only by the dozen, or ₹50.00 by the piece
const SUBS = uid(18) // an option with sub-options: ₹12.00 by the five, ₹15.00 by the three
const ALL = [BOXED, MIXED, PLAIN, FIVES, LEAST, REDUCED, HALF, SUBS]
const [DOZEN, SINGLE, SIZE, SUB_FIVE, SUB_THREE] = [uid(21), uid(22), uid(23), uid(31), uid(32)]
const sku = (id: string) => `LEAST-${id}`

// [price, sale price] of each item a feed carries.
const TOLD: Record<string, [string, string | null]> = {
  [BOXED]: ['236.00', null],
  [MIXED]: ['236.00', null],
  [PLAIN]: ['23.60', null],
  [FIVES]: ['472.00', null],
  [LEAST]: ['236.00', null],
  [REDUCED]: ['240.00', '236.00'],
  [DOZEN]: ['283.20', null],
  [SINGLE]: ['50.00', null],
  [SIZE]: ['45.00', null],
}
const bySku = Object.fromEntries(Object.entries(TOLD).map(([id, t]) => [sku(id), t]))

describe.skipIf(!API_DB_ENABLED)('the smallest amount that can be bought (real DB)', () => {
  let db: typeof import('@/lib/shared/db')

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    await db.query(`INSERT INTO categories (id, name, slug, is_active) VALUES ($1::uuid, 'Least ' || $1::text, 'least-' || $1::text, TRUE)`, [CATEGORY])
    await db.query(
      `INSERT INTO products (id, sku, name, slug, category_id, base_price, price_ex_gst, gst_percentage, has_variants, is_active, stock_status)
       SELECT id, 'LEAST-' || id, 'Least ' || id, 'least-' || id, $2::uuid, 23.60, 20.00, 18, id = ANY($3::uuid[]), TRUE, 'In Stock' FROM unnest($1::uuid[]) AS id`,
      [ALL, CATEGORY, [HALF, SUBS]]
    )
    await db.query(`INSERT INTO product_images (product_id, image_url, file_name, is_primary) SELECT id, 'https://cdn.test/' || id || '.jpg', 'a.jpg', TRUE FROM unnest($1::uuid[]) AS id`, [ALL])
    await db.query(
      `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, is_active, stock_status)
       SELECT id, product_id, 'Opt', 'LEAST-' || id, price, round(price / 1.18, 2), TRUE, 'In Stock' FROM unnest($1::uuid[], $2::uuid[], $3::numeric[]) AS t(id, product_id, price)`,
      [[DOZEN, SINGLE, SIZE], [HALF, HALF, SUBS], [23.6, 50, 1]]
    )
    await db.query(
      `INSERT INTO product_sub_variants (id, product_id, variant_id, sub_variant_name, sku, price, price_ex_gst, is_active, stock_status)
       SELECT id, $2, $3, 'Sub', 'LEAST-' || id, price, round(price / 1.18, 2), TRUE, 'In Stock' FROM unnest($1::uuid[], $4::numeric[]) AS t(id, price)`,
      [[SUB_FIVE, SUB_THREE], SUBS, SIZE, [12, 15]]
    )
    const unit = (name: string, factor: number, product: string, o: { variant?: string; sub?: string; least?: number; base?: boolean } = {}) =>
      db.query(
        `INSERT INTO product_units (product_id, variant_id, sub_variant_id, unit, factor, dimension, is_base, min_qty, qty_step) VALUES ($1, $2, $3, $4, $5, 'count', $6, $7, 1)`,
        [product, o.variant ?? null, o.sub ?? null, name, factor, o.base ?? true, o.least ?? 1]
      )
    await unit('box', 10, BOXED)
    await unit('case', 100, BOXED, { base: false })
    await unit('box', 10, MIXED)
    await unit('pc', 1, MIXED, { base: false })
    await unit('pack', 4, FIVES, { least: 5 })
    await unit('pc', 1, LEAST, { least: 10 })
    await unit('box', 10, REDUCED)
    await unit('dozen', 12, HALF, { variant: DOZEN })
    await unit('five', 5, SUBS, { variant: SIZE, sub: SUB_FIVE })
    await unit('three', 3, SUBS, { variant: SIZE, sub: SUB_THREE })
    // The other prices are as old as the products; this one came down today.
    await db.query(`UPDATE product_price_history SET recorded_at = now() - interval '90 days' WHERE product_id = ANY($1::uuid[])`, [ALL])
    await db.query(`UPDATE product_price_history SET price = 24.00 WHERE product_id = $1`, [REDUCED])
    await db.query(
      `INSERT INTO product_price_history (product_id, price, price_ex_gst, recorded_at) VALUES ($1, 23.60, 20.00, now())`,
      [REDUCED]
    )
  })

  afterAll(async () => {
    for (const table of ['product_units', 'product_images', 'product_sub_variants', 'product_variants'])
      await db.query(`DELETE FROM ${table} WHERE product_id = ANY($1::uuid[])`, [ALL]).catch(() => {})
    await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [ALL]).catch(() => {})
    await db.query('DELETE FROM product_price_history WHERE product_id = ANY($1::uuid[])', [ALL]).catch(() => {})
    await db.query('DELETE FROM categories WHERE id = $1', [CATEGORY]).catch(() => {})
    await endPool()
  })

  it('in the XML feed Google and Meta fetch', async () => {
    const { GET } = await import('@storefront/app/api/(public)/feed/google/route')
    const res = await GET((await apiRequest('GET', `http://localhost/api/feed/google?categories=${CATEGORY}`)) as any)
    const items = (await res.text()).split('<item>').slice(1)
    const of = (item: string, field: string) => item.match(new RegExp(`<g:${field}>([^<]*) INR</g:${field}>`))?.[1] ?? null
    expect(Object.fromEntries(items.map(i => [i.match(/<g:id>([^<]*)/)![1], [of(i, 'price'), of(i, 'sale_price')]]))).toEqual(bySku)
  })

  it('in the Meta catalogue', async () => {
    const { loadCatalogItems } = await import('@/lib/social/catalog')
    const items = (await loadCatalogItems(ALL)).items as any[]
    const amount = (v?: string) => v?.replace(' INR', '') ?? null
    expect(Object.fromEntries(items.map(i => [i.id, [amount(i.price), amount(i.sale_price)]]))).toEqual(bySku)
  })

  it('on the product page, for link previews and in the structured data', async () => {
    const page = await import('@storefront/app/(storefront)/products/[slug]/page')
    const preview = async (id: string) => {
      const meta = await page.generateMetadata({ params: Promise.resolve({ slug: `least-${id}` }) })
      return (meta.other as any)['product:price:amount']
    }
    expect([await preview(BOXED), await preview(MIXED), await preview(FIVES), await preview(HALF), await preview(SUBS)]).toEqual(['236', '236', '472', '50', '45'])

    // The page is one tree of elements; the structured data is a script in it.
    const texts = (node: any): string[] =>
      Array.isArray(node) ? node.flatMap(texts) : node?.props ? [node.props.dangerouslySetInnerHTML?.__html, ...texts(node.props.children)].filter(Boolean) : []
    const offers = async (id: string) => {
      const tree = await page.default({ params: Promise.resolve({ slug: `least-${id}` }), searchParams: Promise.resolve({}) } as any)
      return JSON.parse(texts(tree).find(t => t.includes('"offers"'))!).offers
    }
    expect((await offers(BOXED)).price).toBe(236)
    expect((await offers(PLAIN)).price).toBe(23.6)
    const half = await offers(HALF)
    expect([half.lowPrice, half.highPrice, half.offers.map((o: any) => o.price).sort()]).toEqual([50, 283.2, [283.2, 50]])
  })

  it('in Google Merchant Center', async () => {
    const { syncProductToMerchant } = await import('@/lib/merchant/sync')
    for (const id of ALL) await syncProductToMerchant(id)
    const amount = (v?: { amountMicros: string }) => (v ? (Number(v.amountMicros) / 1e6).toFixed(2) : null)
    const told = google.sent.map(i => [i.offerId, [amount(i.productAttributes.price), amount(i.productAttributes.salePrice)]])
    expect(Object.fromEntries(told)).toEqual(bySku)
  })

  it('of an option with sub-options the cheapest in stock, marked and linked as that one', async () => {
    const SHIRT = uid(41)
    ALL.push(SHIRT)
    const [BLUE, RED, GREEN] = [uid(42), uid(43), uid(44)]
    // [id, option, price, in stock]: blue's cheapest is sold out, red has none left, green's second costs what green does.
    const sizes: [string, string, number | null, boolean][] = [
      [uid(51), BLUE, 40, false], [uid(52), BLUE, 60, true], [uid(53), BLUE, 65, true],
      [uid(54), RED, 55, false], [uid(55), RED, 45, false],
      [uid(56), GREEN, 90, true], [uid(57), GREEN, null, true],
    ]
    await db.query(
      `INSERT INTO products (id, sku, name, slug, category_id, base_price, price_ex_gst, gst_percentage, has_variants, is_active, stock_status)
       VALUES ($1::uuid, 'LEAST-' || $1::text, 'Shirt', 'least-' || $1::text, $2, 75, 63.56, 18, TRUE, TRUE, 'In Stock')`,
      [SHIRT, CATEGORY]
    )
    await db.query(`INSERT INTO product_images (product_id, image_url, file_name, is_primary) VALUES ($1, 'https://cdn.test/shirt.jpg', 'a.jpg', TRUE)`, [SHIRT])
    for (const id of [BLUE, RED, GREEN]) {
      // Blue itself says it is sold out: what it says doesn't count beside its sub-options.
      await db.query(
        `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, is_active, stock_status) VALUES ($1::uuid, $2, $1::text, 'LEAST-' || $1::text, 75, 63.56, TRUE, $3)`,
        [id, SHIRT, id === BLUE ? 'Out of Stock' : 'In Stock']
      )
    }
    for (const [id, option, price, inStock] of sizes) {
      await db.query(
        `INSERT INTO product_sub_variants (id, product_id, variant_id, sub_variant_name, sku, price, is_active, stock_status) VALUES ($1::uuid, $2, $3, $1::text, 'LEAST-' || $1::text, $4, TRUE, $5)`,
        [id, SHIRT, option, price, inStock ? 'In Stock' : 'Out of Stock']
      )
    }
    const offered = {
      [sku(BLUE)]: ['60.00', 'in stock', sku(uid(52))],
      [sku(RED)]: ['45.00', 'out of stock', sku(uid(55))],
      [sku(GREEN)]: ['75.00', 'in stock', sku(uid(57))],
    }
    const opens = (link: string) => new URL(link).searchParams.get('sku')
    const words = (state: string) => state.toLowerCase().replaceAll('_', ' ')

    const { GET } = await import('@storefront/app/api/(public)/feed/google/route')
    const xml = await (await GET((await apiRequest('GET', `http://localhost/api/feed/google?categories=${CATEGORY}`)) as any)).text()
    const of = (item: string, field: string) => item.match(new RegExp(`<(?:g:)?${field}>([^<]*)<`))![1]
    const items = xml.split('<item>').slice(1).filter(i => i.includes(`<g:item_group_id>${sku(SHIRT)}<`))
    expect(Object.fromEntries(items.map(i => [of(i, 'id'), [of(i, 'price').replace(' INR', ''), words(of(i, 'availability')), opens(of(i, 'link'))]]))).toEqual(offered)

    const { loadCatalogItems } = await import('@/lib/social/catalog')
    const meta = (await loadCatalogItems([SHIRT])).items as any[]
    expect(Object.fromEntries(meta.map(i => [i.id, [i.price.replace(' INR', ''), i.availability, opens(i.link)]]))).toEqual(offered)

    const { syncProductToMerchant } = await import('@/lib/merchant/sync')
    google.sent.length = 0
    await syncProductToMerchant(SHIRT)
    const sent = google.sent.map(({ offerId, productAttributes: a }) => [offerId, [(Number(a.price.amountMicros) / 1e6).toFixed(2), words(a.availability), opens(a.link)]])
    expect(Object.fromEntries(sent)).toEqual(offered)

    // A link preview has one price: of the cheapest that is left, not blue's 40.00 or red's 45.00.
    const page = await import('@storefront/app/(storefront)/products/[slug]/page')
    const { other } = await page.generateMetadata({ params: Promise.resolve({ slug: `least-${SHIRT}` }) })
    expect((other as any)['product:price:amount']).toBe('60')
  })
})
