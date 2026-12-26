// @vitest-environment node
//
// DB-backed (jeffi_test): "Add New Product" writes the product and its options in one go, with and without a barcode.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../packages/store-core/integration-tests/db/harness'
import { endPool } from '../../../packages/store-core/integration-tests/db/helpers'

vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: vi.fn(async () => 'localhost') }))
vi.mock('@/lib/catalog/product-action-auth', () => ({ productsWriteError: vi.fn(async () => null) }))
vi.mock('@/lib/admin/draft-locks', () => ({ actionActor: vi.fn(async () => null), lockNewDraft: vi.fn(async () => {}) }))
vi.mock('@/lib/i18n/content/save', () => ({ trackTranslations: vi.fn(async () => vi.fn(async () => {})) }))
vi.mock('@/lib/shared/google-sheets', () => ({ syncProductToSheet: vi.fn(async () => {}) }))
vi.mock('@/lib/merchant/sync', () => ({ syncProductToMerchant: vi.fn(async () => {}) }))
vi.mock('@/lib/amazon/sync', () => ({ syncProductToAmazon: vi.fn(async () => {}) }))

describe.skipIf(!API_DB_ENABLED)('add a product (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let createProduct: typeof import('@admin/app/(admin)/admin/products/add/actions').createProduct
  let category = ''
  const tag = uniqueSuffix()
  const made: string[] = []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    ;({ createProduct } = await import('@admin/app/(admin)/admin/products/add/actions'))
    category = (await db.queryOne<{ id: string }>(`INSERT INTO categories (name, slug) VALUES ($1, $1) RETURNING id`, [`create-${tag}`]))!.id
  })
  afterAll(async () => {
    if (db) {
      await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [made])
      await db.query('DELETE FROM categories WHERE id = $1', [category])
    }
    await endPool()
  })

  const save = async (fields: Record<string, string>) => {
    const id = randomUUID()
    made.push(id)
    const fd = new FormData()
    const all = { product_id: id, name: `Drill ${id.slice(0, 6)} ${tag}`, category_id: category, gst_percentage: '18', weight_grams: '500', package_type: 'flat_poly_m', intent: 'publish', _no_redirect: '1', ...fields }
    for (const [k, v] of Object.entries(all)) fd.set(k, v)
    expect(await createProduct(fd)).toMatchObject({ ok: true })
    return id
  }
  const barcodes = (table: 'products' | 'product_variants', id: string) =>
    db.queryMany(`SELECT gtin, gtin_source, gtin_updated_at IS NOT NULL AS dated FROM ${table} WHERE ${table === 'products' ? 'id' : 'product_id'} = $1 ORDER BY sku`, [id])

  it('one product, with and without a barcode', async () => {
    const plain = await save({ base_price: '118', mrp: '150' })
    expect(await barcodes('products', plain)).toEqual([{ gtin: null, gtin_source: null, dated: false }])
    const coded = await save({ base_price: '118', mrp: '150', gtin: '4006381333931' })
    expect(await barcodes('products', coded)).toEqual([{ gtin: '4006381333931', gtin_source: 'manual', dated: true }])
  })

  it('holds a product saved as a draft, not one published at once', async () => {
    const { lockNewDraft } = await import('@/lib/admin/draft-locks')
    vi.mocked(lockNewDraft).mockClear()
    const published = await save({ base_price: '118', mrp: '150' })
    const draft = await save({ base_price: '118', mrp: '150', intent: 'draft' })
    const held = vi.mocked(lockNewDraft).mock.calls.map(c => c[2])
    expect(held).toEqual([draft])
    expect(held).not.toContain(published)
  })

  it('a product with options', async () => {
    const option = { price: '118', mrp: '150', price_ex_gst: '100', weight_grams: '500', package_type: 'flat_poly_m' }
    const id = await save({
      has_variants: 'true',
      variant_type: 'Size',
      variants_json: JSON.stringify([
        { ...option, variant_name: 'A5', gtin: '4006381333948' },
        { ...option, variant_name: 'B5' },
      ]),
    })
    expect(await barcodes('product_variants', id)).toEqual([
      { gtin: '4006381333948', gtin_source: 'manual', dated: true },
      { gtin: null, gtin_source: null, dated: false },
    ])
  })

  it('keeps the options in the order they were entered', async () => {
    const option = { price: '118', mrp: '150', price_ex_gst: '100', weight_grams: '500', package_type: 'flat_poly_m' }
    const id = await save({
      has_variants: 'true',
      variant_type: 'Size',
      variants_json: JSON.stringify(['M', 'S', 'XL', 'L'].map(variant_name => ({ ...option, variant_name }))),
    })
    const rows = await db.queryMany<{ variant_name: string }>(
      'SELECT variant_name FROM product_variants WHERE product_id = $1 ORDER BY created_at, variant_name',
      [id]
    )
    expect(rows.map(r => r.variant_name)).toEqual(['M', 'S', 'XL', 'L'])
  })
})
