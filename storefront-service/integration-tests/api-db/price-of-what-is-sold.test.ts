// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): what the shop's cards, lists, search, wishlist and the app are told a product costs.
// Sold only in packs it is one pack's price with the pack; with options, the cheapest that can be bought.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeCustomerSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next-intl/server', async () => (await import('../../../infra/shared/store-core/tests/helpers/next-intl')).server)
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: async () => false }))
vi.mock('@/lib/catalog/site-controls', async original => {
  const real = await original<typeof import('@/lib/catalog/site-controls')>()
  return { ...real, getFeatureFlags: async () => ({ ...(await real.getFeatureFlags()), gstEnabled: gst.on }) }
})
const gst = vi.hoisted(() => ({ on: true }))

const tag = uniqueSuffix()
const uid = (n: number) => `${tag.slice(0, 8)}-${tag.slice(8, 12)}-4000-9000-0000000000${String(n).padStart(2, '0')}`
const USER = uid(1)
const CATEGORY = uid(2)
const PARENT = uid(3) // the first main category: the listing's banners and the homepage's showcase
// ₹23.60 a piece with 18% GST (₹20.00 without), MRP ₹30.00.
const BOXED = uid(11) // only by the box of 10
const MIXED = uid(12) // by the box or by the piece, the box its default unit
const PLAIN = uid(13) // no units
const FIVES = uid(14) // only by the pack of 4, at least 5 packs
// Their options carry the price.
const HALF = uid(15) // ₹23.60 a piece but only by the dozen, or ₹50.00 by the piece
const PACKS = uid(16) // ₹10.00 by the box of 10, or ₹30.00 by the pair
const SUBS = uid(17) // sub-options: ₹12.00 by the five, ₹15.00 by the three
const OWN = uid(18) // a box of 10 for the product, but its options, ₹14.00 and ₹20.00 (MRP ₹22.00), are sold by the piece
const LOOSE = uid(19) // by the piece or by the box, the piece its default unit
const NONE = uid(20) // by the box of 10 or the case of 100, neither marked as the default
// Options by the piece, whose price and MRP stand together.
const SIZES = uid(41) // S ₹100 without an MRP, XL ₹300 with ₹600: nothing is off
const STALE = uid(42) // S ₹100 with an MRP of ₹120, and ₹900 left on the product: 17% off, not 89%
const LENT = uid(43) // ₹100 without an MRP, ₹150 on the product
const UNFIT = uid(44) // ₹100 without an MRP, ₹90 on the product
const BARE = uid(45) // one option without a price of its own, which costs the product's ₹80 (MRP ₹95), and one at ₹120
const PASSED = uid(46) // sub-options without prices, which cost what their option does: ₹20 (MRP ₹25), not the ₹999 left on the product
const [S, XL, S_120, SAME_S, LENT_1, UNFIT_1, BARE_1, BARE_2, FREE, PASSED_1] = [51, 52, 53, 54, 55, 56, 57, 58, 59, 60].map(uid)
const [DOZEN, SINGLE, TENS, PAIRS, SIZE, LESS, MORE] = [uid(21), uid(22), uid(23), uid(24), uid(25), uid(26), uid(27)]
const [SUB_FIVE, SUB_THREE] = [uid(31), uid(32)]
const ALL = [BOXED, MIXED, PLAIN, FIVES, HALF, PACKS, SUBS, OWN, LOOSE, NONE, SIZES, STALE, LENT, UNFIT, BARE, PASSED]
const slug = (id: string) => `sold-${id}`

// [price, MRP, has options, [pack, size, least quantity]]
const WITH_GST: Record<string, unknown[]> = {
  [BOXED]: [236, 300, false, ['box', 10, 1]],
  [MIXED]: [236, 300, false, ['box', 10, 1]],
  [PLAIN]: [23.6, 30, false, null],
  [FIVES]: [94.4, 120, false, ['pack', 4, 5]],
  [HALF]: [50, 60, true, null],
  [PACKS]: [60, null, true, ['pair', 2, 1]],
  [SUBS]: [45, null, true, ['three', 3, 1]],
  [OWN]: [14, null, true, null],
  [LOOSE]: [23.6, 30, false, null],
  [NONE]: [236, 300, false, ['box', 10, 1]],
  [SIZES]: [100, null, true, null],
  [STALE]: [100, 120, true, null],
  [LENT]: [100, 150, true, null],
  [UNFIT]: [100, null, true, null],
  [BARE]: [80, 95, true, null],
  [PASSED]: [20, 25, true, null],
}
const WITHOUT_GST: Record<string, unknown[]> = {
  [BOXED]: [200, 254.24, false, ['box', 10, 1]],
  [MIXED]: [200, 254.24, false, ['box', 10, 1]],
  [PLAIN]: [20, 25.42, false, null],
  [FIVES]: [80, 101.69, false, ['pack', 4, 5]],
  [HALF]: [42.37, 50.85, true, null],
  [PACKS]: [50.84, null, true, ['pair', 2, 1]],
  [SUBS]: [38.13, null, true, ['three', 3, 1]],
  [OWN]: [11.86, null, true, null],
  [LOOSE]: [20, 25.42, false, null],
  [NONE]: [200, 254.24, false, ['box', 10, 1]],
  [SIZES]: [84.75, null, true, null],
  [STALE]: [84.75, 101.69, true, null],
  [LENT]: [84.75, 127.12, true, null],
  [UNFIT]: [84.75, null, true, null],
  [BARE]: [67.8, 80.51, true, null],
  [PASSED]: [16.95, 21.19, true, null],
}

describe.skipIf(!API_DB_ENABLED)('the price of what is sold (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let cards: typeof import('@/lib/catalog/product-cards')
  let sid = ''

  const get = async (handler: any, path: string, ctx?: unknown) => {
    const res: Response = await handler((await apiRequest('GET', `http://localhost${path}`, { sid })) as any, ctx)
    expect(res.status).toBe(200)
    return res.json()
  }
  const said = (c: any) => [c.displayPrice, c.mrp, c.hasVariants, c.pack ? [c.pack.unit, Number(c.pack.factor), Number(c.pack.min_qty)] : null]
  /** What each product's card says, from the rows a list hands out. */
  const onCards = (rows: any[]) => Object.fromEntries(cards.cardPropsFor(rows, gst.on).map(c => [c.id, said(c)]))

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    cards = await import('@/lib/catalog/product-cards')
    await db.query(`INSERT INTO users (id, email, first_name, last_name) VALUES ($1, $2, 'Price', 'Tester')`, [USER, `apitest-price-${tag}@jeffi.test`])
    for (const [id, parent] of [[PARENT, null], [CATEGORY, PARENT]])
      await db.query(`INSERT INTO categories (id, name, slug, parent_category_id, display_order, is_active) VALUES ($1::uuid, 'Sold ' || $1::text, 'sold-' || $1::text, $2, -1000, TRUE)`, [id, parent])
    const options = [HALF, PACKS, SUBS, OWN, SIZES, STALE, LENT, UNFIT, BARE, PASSED]
    await db.query(
      `INSERT INTO products (id, sku, name, slug, category_id, base_price, price_ex_gst, mrp, gst_percentage, has_variants, is_featured, is_active, stock_status)
       SELECT id, 'SOLD-' || id, 'Soldas ' || id, 'sold-' || id, $2::uuid, CASE WHEN id = ANY($3::uuid[]) THEN 0 ELSE 23.60 END, CASE WHEN id = ANY($3::uuid[]) THEN NULL ELSE 20.00 END,
              CASE WHEN id = ANY($3::uuid[]) THEN NULL ELSE 30.00 END, 18, id = ANY($3::uuid[]), id = ANY($3::uuid[]), TRUE, 'In Stock' FROM unnest($1::uuid[]) AS id`,
      [ALL, CATEGORY, options]
    )
    for (const [id, price, ex, mrp] of [[STALE, 0, null, 900], [LENT, 0, null, 150], [UNFIT, 0, null, 90], [BARE, 80, 67.8, 95], [PASSED, 999, 846.61, null]])
      await db.query('UPDATE products SET base_price = $2, price_ex_gst = $3, mrp = $4 WHERE id = $1', [id, price, ex, mrp])
    const option = (id: string, product: string, price: number | null, ex: number | null, mrp: number | null) =>
      db.query(
        `INSERT INTO product_variants (id, product_id, variant_name, sku, price, price_ex_gst, mrp, is_active, stock_status) VALUES ($1::uuid, $2, 'Opt ' || $1::text, 'SOLD-' || $1::text, $3, $4, $5, TRUE, 'In Stock')`,
        [id, product, price, ex, mrp]
      )
    await option(DOZEN, HALF, 23.6, 20, 30)
    await option(SINGLE, HALF, 50, 42.37, 60)
    await option(TENS, PACKS, 10, 8.47, null)
    await option(PAIRS, PACKS, 30, 25.42, null)
    await option(SIZE, SUBS, 1, 0.85, null) // its sub-options are what is sold
    await option(LESS, OWN, 14, 11.86, null)
    await option(MORE, OWN, 20, 16.95, 22)
    await option(XL, SIZES, 300, 254.24, 600)
    await option(S, SIZES, 100, 84.75, null)
    await option(S_120, STALE, 100, 84.75, 120)
    await option(SAME_S, STALE, 100, 84.75, 180) // costs the same: the lower MRP counts
    await option(LENT_1, LENT, 100, 84.75, null)
    await option(FREE, LENT, 0, null, 500) // no price: not on offer
    await option(UNFIT_1, UNFIT, 100, 84.75, null)
    await option(BARE_1, BARE, null, null, null)
    await option(BARE_2, BARE, 120, 101.69, 130)
    await option(PASSED_1, PASSED, 20, 16.95, 25)
    for (const sub of [61, 62].map(uid))
      await db.query(
        `INSERT INTO product_sub_variants (id, product_id, variant_id, sub_variant_name, sku, is_active, stock_status) VALUES ($1::uuid, $2, $3, $1::text, 'SOLD-' || $1::text, TRUE, 'In Stock')`,
        [sub, PASSED, PASSED_1]
      )
    await db.query(
      `INSERT INTO product_sub_variants (id, product_id, variant_id, sub_variant_name, sku, price, price_ex_gst, is_active, stock_status)
       VALUES ($1::uuid, $3, $4, 'Five', 'SOLD-' || $1::text, 12.00, 10.17, TRUE, 'In Stock'), ($2::uuid, $3, $4, 'Three', 'SOLD-' || $2::text, 15.00, 12.71, TRUE, 'In Stock')`,
      [SUB_FIVE, SUB_THREE, SUBS, SIZE]
    )
    const unit = (name: string, factor: number, of: { product: string; variant?: string; sub?: string; least?: number; base?: boolean }) =>
      db.query(
        `INSERT INTO product_units (product_id, variant_id, sub_variant_id, unit, factor, dimension, is_base, min_qty, qty_step) VALUES ($1, $2, $3, $4, $5, 'count', $6, $7, $7)`,
        [of.product, of.variant ?? null, of.sub ?? null, name, factor, of.base ?? true, of.least ?? 1]
      )
    await unit('box', 10, { product: BOXED })
    await unit('case', 100, { product: BOXED, base: false })
    await unit('box', 10, { product: MIXED })
    await unit('pc', 1, { product: MIXED, base: false })
    await unit('pc', 1, { product: LOOSE })
    await unit('box', 10, { product: LOOSE, base: false })
    await unit('case', 100, { product: NONE, base: false })
    await unit('box', 10, { product: NONE, base: false })
    await unit('pack', 4, { product: FIVES, least: 5 })
    await unit('dozen', 12, { product: HALF, variant: DOZEN })
    await unit('box', 10, { product: PACKS, variant: TENS })
    await unit('pair', 2, { product: PACKS, variant: PAIRS })
    await unit('five', 5, { product: SUBS, variant: SIZE, sub: SUB_FIVE })
    await unit('three', 3, { product: SUBS, variant: SIZE, sub: SUB_THREE })
    await unit('box', 10, { product: OWN })
    for (const variant of [LESS, MORE]) await unit('pc', 1, { product: OWN, variant })
    const auth = await import('@/lib/auth/auth-sessions')
    ;({ sid } = await makeCustomerSession(auth, USER))
  })

  beforeEach(() => {
    gst.on = true
  })

  afterAll(async () => {
    for (const sql of [
      'DELETE FROM wishlist_items WHERE product_id = ANY($1::uuid[])',
      'DELETE FROM product_units WHERE product_id = ANY($1::uuid[])',
      'DELETE FROM product_sub_variants WHERE product_id = ANY($1::uuid[])',
      'DELETE FROM product_variants WHERE product_id = ANY($1::uuid[])',
      'DELETE FROM products WHERE id = ANY($1::uuid[])',
      'DELETE FROM product_price_history WHERE product_id = ANY($1::uuid[])',
    ])
      await db.query(sql, [ALL]).catch(() => {})
    for (const id of [CATEGORY, PARENT]) await db.query('DELETE FROM categories WHERE id = $1', [id]).catch(() => {})
    await db.query('DELETE FROM users WHERE id = $1', [USER]).catch(() => {})
    await endPool()
  })

  it.each([
    ['with GST', true, WITH_GST],
    ['without GST', false, WITHOUT_GST],
  ])('the cards of homepage rows, carousels and picks, %s', async (_name, on, expected) => {
    gst.on = on
    expect(onCards(await cards.getProductCardsByIds(ALL))).toEqual(expected)
  })

  it.each([
    ['with GST', true, WITH_GST],
    ['without GST', false, WITHOUT_GST],
  ])('what the shop sorts, filters and compares by is what the card says, %s', async (_name, on, expected) => {
    const { SHOWN_SAVING_SQL, shownOffSql, shownPriceSql, shownWithinSql } = await import('@/lib/queries/shared')
    const rows = await db.queryMany<any>(
      `SELECT p.id, ${shownPriceSql(on)} AS price, ${shownOffSql(on)} AS off, ${SHOWN_SAVING_SQL} AS saving, ${shownWithinSql(on, '$2', '$3')} AS within
         FROM products p WHERE p.id = ANY($1::uuid[])`,
      [ALL, 45, 60]
    )
    const off = ([price, mrp]: any) => (mrp > price ? mrp - price : 0)
    for (const r of rows) {
      const card = expected[r.id] as any
      expect([r.id, Number(r.price), Number(r.off).toFixed(2), Number(r.saving), r.within]).toEqual([
        r.id,
        card[0],
        (off(card) / (card[1] ?? 1)).toFixed(2),
        Number(off(WITH_GST[r.id]).toFixed(2)),
        card[0] >= 45 && card[0] <= 60,
      ])
    }
    expect(rows).toHaveLength(ALL.length)
  })

  it.each([
    ['with GST', true, WITH_GST],
    ['without GST', false, WITHOUT_GST],
  ])('the list of a category, %s', async (_name, on, expected) => {
    gst.on = on
    const { GET } = await import('@storefront/app/api/(public)/products/route')
    const { products } = await get(GET, `/api/products?category=${slug(CATEGORY)}&limit=50`)
    expect(onCards(products)).toEqual(expected)
    // One answer per question: the raw column stays inside.
    expect(products.some((p: any) => 'sold_as' in p)).toBe(false)
  })

  it('the product listing the shop and the app page through, and its category banners', async () => {
    const { GET } = await import('@storefront/app/api/(public)/products/listing/route')
    const { products, categoryBanners } = await get(GET, `/api/products/listing?category=${slug(CATEGORY)}`)
    expect(Object.fromEntries(products.map((c: any) => [c.id, said(c)]))).toEqual(WITH_GST)
    const banner = categoryBanners.find((c: any) => c.id === PARENT)
    const price = (c: any) => [c.id, c.displayPrice, c.hasVariants, c.pack?.unit ?? null]
    expect(banner.products).toHaveLength(12)
    expect(banner.products.map(price)).toEqual(banner.products.map(({ id }: any) => [id, WITH_GST[id][0], WITH_GST[id][2], (WITH_GST[id][3] as unknown[] | null)?.[0] ?? null]))
  })

  it('the homepage’s category showcase', async () => {
    const { loadSectionDataWith } = await import('@/lib/catalog/homepage-model')
    const base: any = { locale: null, surface: 'web', page: 'home', audience: 'store', shared: { gstEnabled: true } }
    const { categoryShowcase } = await loadSectionDataWith([{ id: 's', type: 'category_showcase', is_active: true, config: {} } as any], base)
    const shown = onCards(categoryShowcase.find((c: any) => c.id === PARENT).products)
    // Five of them, the featured ones first: those with options.
    expect(Object.keys(shown)).toHaveLength(5)
    for (const id of Object.keys(shown)) expect([shown[id][0], shown[id][3]]).toEqual([WITH_GST[id][0], WITH_GST[id][3]])
  })

  it('search, and the compare page’s product picker', async () => {
    const search = await import('@storefront/app/api/(public)/search/route')
    const found = await get(search.GET, `/api/search?q=${encodeURIComponent(`Soldas ${BOXED}`)}`)
    expect(onCards(found.products.filter((p: any) => p.id === BOXED))).toEqual({ [BOXED]: [236, null, false, ['box', 10, 1]] }) // it shows no MRP
    const { GET } = await import('@storefront/app/api/(public)/products/search/route')
    const pick = async (id: string) => {
      const [p] = await get(GET, `/api/products/search?q=${encodeURIComponent(`Soldas ${id}`)}`)
      return [p.shown_price, p.pack?.unit ?? null, Number(p.price)]
    }
    // The last is a piece's price, which a quotation goes by.
    expect(await pick(BOXED)).toEqual([236, 'box', 23.6])
    expect(await pick(MIXED)).toEqual([236, 'box', 23.6])
    expect(await pick(LOOSE)).toEqual([23.6, null, 23.6])
    expect(await pick(SUBS)).toEqual([45, 'three', 12])
  })

  it('the wishlist, with the price when saved on the same pack', async () => {
    const wishlist = await import('@storefront/app/api/(public)/wishlist/route')
    for (const productId of ALL) await wishlist.POST((await apiRequest('POST', 'http://localhost/api/wishlist', { sid, body: { productId } })) as any)
    const { items } = await get(wishlist.GET, '/api/wishlist')
    expect(onCards(items.map((i: any) => ({ ...i.products, id: i.product_id })))).toEqual(WITH_GST)
    // What the same thing cost when saved, and costs today.
    const both = (list: any[]) => Object.fromEntries(list.map((i: any) => [i.product_id, [Number(i.snapshot_price), Number(i.current_price)]]))
    const asSaved = Object.fromEntries(Object.entries(WITH_GST).map(([id, [price]]) => [id, [price, price]]))
    expect(both(items)).toEqual(asSaved)

    // The pair, one of the sub-options, and an option by the piece get cheaper; a cheaper option is new.
    const cut = (table: string, id: string, price: number) => db.query(`UPDATE ${table} SET price = $2 WHERE id = $1`, [id, price])
    await cut('product_variants', PAIRS, 24)
    await cut('product_sub_variants', SUB_THREE, 12)
    await cut('product_variants', LESS, 7)
    await db.query('UPDATE products SET base_price = 70 WHERE id = $1', [BARE])
    const fresh = uid(28)
    await db.query(`INSERT INTO product_variants (id, product_id, variant_name, sku, price, is_active, stock_status) VALUES ($1::uuid, $2, 'New', 'SOLD-' || $1::text, 5, TRUE, 'In Stock')`, [fresh, HALF])
    const now = (await get(wishlist.GET, '/api/wishlist')).items
    expect(both(now)).toEqual({ ...asSaved, [PACKS]: [60, 48], [SUBS]: [45, 36], [OWN]: [14, 7], [HALF]: [5, 5], [BARE]: [80, 70] })
    await db.query('DELETE FROM product_variants WHERE id = $1', [fresh])
    await cut('product_variants', PAIRS, 30)
    await cut('product_sub_variants', SUB_THREE, 15)
    await cut('product_variants', LESS, 14)
    await db.query('UPDATE products SET base_price = 80 WHERE id = $1', [BARE])
  })

  it('the lowest price of the last 30 days: nothing is known of an option that costs what another level does', async () => {
    const { PRIOR_PRICE_SQL } = await import('@/lib/queries/shared')
    const rows = await db.queryMany<any>(`SELECT p.id FROM products p WHERE p.id = ANY($1::uuid[]) AND ${PRIOR_PRICE_SQL} IS NOT NULL`, [[STALE, BARE, PASSED]])
    expect(rows.map(r => r.id)).toEqual([STALE]) // recorded are only BARE's other option at ₹120, and the ₹999 of PASSED
  })

  it('"From" stands where what is sold costs differently: packs, not the pieces in them', async () => {
    const { PRICE_VARIES_SQL } = await import('@/lib/queries/shared')
    const varies = async () =>
      (await db.queryMany<any>(`SELECT p.id, ${PRICE_VARIES_SQL} AS v FROM products p WHERE p.id = ANY($1::uuid[]) ORDER BY 1`, [ALL])).filter(r => r.v).map(r => r.id)
    expect(await varies()).toEqual([HALF, PACKS, SUBS, OWN, SIZES, BARE].sort())
    // A box of ten at ₹10.00 a piece and a pair at ₹50.00 a piece cost ₹100.00 each; at ₹10.00 a piece both they don't.
    await db.query('UPDATE product_variants SET price = 50 WHERE id = $1', [PAIRS])
    expect(await varies()).not.toContain(PACKS)
    await db.query('UPDATE product_variants SET price = 10 WHERE id = $1', [PAIRS])
    expect(await varies()).toContain(PACKS)
    await db.query('UPDATE product_variants SET price = 30 WHERE id = $1', [PAIRS])
  })

  it('the app’s product page: prices per piece for its buy box, the pack for its cards', async () => {
    const { GET } = await import('@storefront/app/api/(public)/products/slug/[slug]/route')
    const { product } = await get(GET, `/api/products/slug/${slug(BOXED)}`, { params: Promise.resolve({ slug: slug(BOXED) }) })
    expect(Number(product.base_price)).toBe(23.6)
    expect(product.product_units).toHaveLength(2)
    expect(onCards([product])).toEqual({ [BOXED]: [236, 300, false, ['box', 10, 1]] })
  })

  it('a reduced price: the lowest of the 30 days before is one pack’s too', async () => {
    await db.query(`UPDATE product_price_history SET recorded_at = now() - interval '90 days', price = 25.00, price_ex_gst = 21.19 WHERE product_id = $1`, [BOXED])
    await db.query('UPDATE products SET base_price = 24.00 WHERE id = $1', [BOXED])
    await db.query('UPDATE products SET base_price = 23.60 WHERE id = $1', [BOXED])
    const [card] = cards.cardPropsFor(await cards.getProductCardsByIds([BOXED]), true)
    expect([card.displayPrice, card.priorPrice?.price]).toEqual([236, 240])
  })
})
