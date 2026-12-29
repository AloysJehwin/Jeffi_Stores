// @vitest-environment node
//
// DB-backed (jeffi_test): "Add New Product" writes the product and its options in one go, with and without a barcode,
// and stores everything else the form posts: details, suppliers, FAQs, services and media.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: vi.fn(async () => 'localhost') }))
vi.mock('@/lib/catalog/product-action-auth', () => ({ productsWriteError: vi.fn(async () => null) }))
vi.mock('@/lib/admin/draft-locks', async orig => ({ ...(await orig<object>()), actionActor: vi.fn(async () => null), lockNewDraft: vi.fn(async () => {}) }))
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
  const suppliers = [randomUUID(), randomUUID()]

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    ;({ createProduct } = await import('@admin/app/(admin)/admin/products/add/actions'))
    category = (await db.queryOne<{ id: string }>(`INSERT INTO categories (name, slug) VALUES ($1, $1) RETURNING id`, [`create-${tag}`]))!.id
    for (const [i, id] of suppliers.entries()) await db.query('INSERT INTO suppliers (id, name) VALUES ($1, $2)', [id, `Supplier ${i + 1} ${tag}`])
  })
  afterAll(async () => {
    if (db) {
      await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [made])
      await db.query('DELETE FROM categories WHERE id = $1', [category])
      await db.query('DELETE FROM suppliers WHERE id = ANY($1::uuid[])', [suppliers])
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
  // Exactly the fields given, as a caller that posts little does.
  const post = async (fields: Record<string, string>) => {
    const id = randomUUID()
    made.push(id)
    const fd = new FormData()
    for (const [k, v] of Object.entries({ product_id: id, _no_redirect: '1', ...fields })) fd.set(k, v)
    return { id, result: await createProduct(fd) }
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

  it('a sub-option added in a draft is published with its own selling units', async () => {
    const option = { price: '118', mrp: '150', price_ex_gst: '100', weight_grams: '500', package_type: 'flat_poly_m' }
    const id = await save({ has_variants: 'true', variant_type: 'Size', variants_json: JSON.stringify([{ ...option, variant_name: 'A5' }]) })
    const variant = (await db.queryOne<{ id: string }>('SELECT id FROM product_variants WHERE product_id = $1', [id]))!.id
    const units = await db.queryMany('SELECT * FROM product_units WHERE product_id = $1', [id])
    const sub = (n: number, name: string) => ({ id: `draft-sv-${n}`, variant_id: variant, sku: `${id.slice(0, 8)}-${n}`, sub_variant_name: name, price: '118', mrp: '150', price_ex_gst: '100', is_active: true })
    const own = (svId: string, unit: string, factor: number, base: boolean) => ({ variant_id: variant, sub_variant_id: svId, unit, factor, is_base: base, dimension: 'count', qty_step: 1, min_qty: 1 })
    await db.query('INSERT INTO product_drafts (product_id, sub_variants, units) VALUES ($1, $2::jsonb, $3::jsonb)', [
      id,
      JSON.stringify([sub(1, 'Ruled'), sub(2, 'Plain')]),
      // The last one belongs to a sub-option added and taken out again.
      JSON.stringify([...units, own('draft-sv-1', 'pcs', 1, true), own('draft-sv-1', 'box', 10, false), own('draft-sv-9', 'pcs', 1, true)]),
    ])
    const { publishProductDraft } = await import('@/lib/catalog/product-draft')
    await publishProductDraft(id)
    const rows = await db.queryMany<{ name: string; unit: string | null; factor: string | null }>(
      `SELECT sv.sub_variant_name AS name, pu.unit, pu.factor::float8 AS factor FROM product_sub_variants sv
         LEFT JOIN product_units pu ON pu.sub_variant_id = sv.id WHERE sv.product_id = $1 ORDER BY 1, 3`,
      [id]
    )
    expect(rows).toEqual([
      { name: 'Plain', unit: null, factor: null },
      { name: 'Ruled', unit: 'pcs', factor: 1 },
      { name: 'Ruled', unit: 'box', factor: 10 },
    ])
  })

  // What the form posts beside the basics; untouched switches post their defaults.
  const [s1, s2] = suppliers
  const details = {
    extra_delivery_days: '2',
    barcode: '8901234567890',
    isbn: '9780306406157',
    asin: 'B000TEST01',
    brand_part_number: 'BP-77',
    country_of_origin: 'de',
    shelf_life_days: '365',
    grade: 'A',
    specifications: JSON.stringify({ Power: '500 W', Chuck: '13 mm' }),
    color: 'Blue',
    color_hex: '#1e40af',
    volume_ml: '1.5',
    net_weight_grams: '1450',
    fragile: 'true',
    hazardous: 'false',
    flammable: 'true',
    perishable: 'true',
    serialized: 'true',
    certifications: 'CE, ISI',
    compliance_standard: 'IS 13252',
    safety_rating: 'IP54',
    warranty_months: '24',
    warranty_type: 'manufacturer',
    condition: 'refurbished',
    is_cod_allowed: 'true',
    launch_date: '2026-01-15',
    discontinue_date: '2028-12-31',
    sort_order: '7',
    handling_days: '3',
    shipping_class: 'heavy',
    is_oversized: 'true',
    license_type: '',
    file_format: '',
    platform_compatibility: '',
    is_subscription: 'true',
    subscription_intervals: 'monthly,quarterly',
    subscription_price: '99',
    subscription_prices: JSON.stringify({ monthly: 99, quarterly: 279 }),
    subscription_total_cycles: '12',
    subscription_min_cycles: '3',
    is_bundle: 'true',
    meta_title: 'Impact drill for walls',
    meta_description: 'A 500 W drill for brick and concrete.',
    is_searchable: 'false',
    tax_class: 'reduced',
    inclusive_tax: 'true',
    age_min: '18',
    age_max: '99',
    target_gender: 'unisex',
    target_audience: 'DIY, Pros',
    inventory_sync: 'true',
    low_stock_threshold: '4',
    model_number: 'GSB 500',
    in_the_box: 'Drill, case',
    meta_keywords: 'drill, impact',
  }
  const detailRow = (id: string) =>
    db.queryOne(
      `SELECT extra_delivery_days, barcode, isbn, asin, brand_part_number, country_of_origin, shelf_life_days, grade, specifications,
              color, color_hex, volume_ml::float8 AS volume_ml, net_weight_grams, fragile, hazardous, flammable, perishable, serialized,
              certifications, compliance_standard, safety_rating, warranty_months, warranty_type, condition, is_cod_allowed,
              launch_date::text AS launch_date, discontinue_date::text AS discontinue_date, sort_order, handling_days, shipping_class,
              is_oversized, license_type, file_format, platform_compatibility, is_subscription, subscription_intervals,
              subscription_interval, subscription_price::float8 AS subscription_price, subscription_total_cycles,
              subscription_min_cycles, subscription_prices, is_bundle, meta_title, meta_description, is_searchable, tax_class,
              inclusive_tax, age_min, age_max, target_gender, target_audience, inventory_sync,
              low_stock_threshold::float8 AS low_stock_threshold, stock_status, model_number, in_the_box, meta_keywords
         FROM products WHERE id = $1`,
      [id]
    )
  const supplierRows = (id: string) =>
    db.queryMany(
      `SELECT v.variant_name AS option, ps.supplier_id, ps.unit_cost::float8 AS cost, ps.is_preferred, ps.currency, ps.moq::float8 AS moq,
              ps.lead_time_days, ps.notes, ps.is_active
         FROM product_suppliers ps LEFT JOIN product_variants v ON v.id = ps.variant_id
        WHERE ps.product_id = $1 ORDER BY v.variant_name NULLS FIRST, ps.unit_cost`,
      [id]
    )
  const counts = (id: string) =>
    db.queryOne(
      `SELECT (SELECT count(*)::int FROM product_suppliers WHERE product_id = $1) AS suppliers,
              (SELECT count(*)::int FROM product_faqs WHERE product_id = $1) AS faqs,
              (SELECT count(*)::int FROM product_addons WHERE product_id = $1) AS services,
              (SELECT count(*)::int FROM product_media WHERE root_product_id = $1) AS media`,
      [id]
    )

  it('stores every detail the form posts, with the product suppliers', async () => {
    const id = await save({
      base_price: '118',
      mrp: '150',
      ...details,
      supplier_id: s1,
      product_suppliers_json: JSON.stringify([
        { supplier_id: s2, unit_cost: '61', is_preferred: false, moq: null, lead_time_days: null, notes: null, currency: 'EUR' },
        { supplier_id: s1, unit_cost: '58.5', is_preferred: true, moq: '25', lead_time_days: '4', notes: 'Pallet rate', currency: 'EUR' },
      ]),
    })
    expect(await detailRow(id)).toEqual({
      extra_delivery_days: 2,
      barcode: '8901234567890',
      isbn: '9780306406157',
      asin: 'B000TEST01',
      brand_part_number: 'BP-77',
      country_of_origin: 'DE',
      shelf_life_days: 365,
      grade: 'A',
      specifications: { Power: '500 W', Chuck: '13 mm' },
      color: 'Blue',
      color_hex: '#1e40af',
      volume_ml: 1.5,
      net_weight_grams: 1450,
      fragile: true,
      hazardous: false,
      flammable: true,
      perishable: true,
      serialized: true,
      certifications: ['CE', 'ISI'],
      compliance_standard: 'IS 13252',
      safety_rating: 'IP54',
      warranty_months: 24,
      warranty_type: 'manufacturer',
      condition: 'refurbished',
      is_cod_allowed: true,
      launch_date: '2026-01-15',
      discontinue_date: '2028-12-31',
      sort_order: 7,
      handling_days: 3,
      shipping_class: 'heavy',
      is_oversized: true,
      license_type: null,
      file_format: null,
      platform_compatibility: null,
      is_subscription: true,
      subscription_intervals: ['monthly', 'quarterly'],
      subscription_interval: 'monthly',
      subscription_price: 99,
      subscription_total_cycles: 12,
      subscription_min_cycles: 3,
      subscription_prices: { monthly: 99, quarterly: 279 },
      is_bundle: true,
      meta_title: 'Impact drill for walls',
      meta_description: 'A 500 W drill for brick and concrete.',
      is_searchable: false,
      tax_class: 'reduced',
      inclusive_tax: true,
      age_min: 18,
      age_max: 99,
      target_gender: 'unisex',
      target_audience: ['DIY', 'Pros'],
      inventory_sync: true,
      low_stock_threshold: 4,
      // Tracked stock with nothing received yet.
      stock_status: 'Out of Stock',
      model_number: 'GSB 500',
      in_the_box: 'Drill, case',
      meta_keywords: ['drill', 'impact'],
    })
    expect(await supplierRows(id)).toEqual([
      { option: null, supplier_id: s1, cost: 58.5, is_preferred: true, currency: 'EUR', moq: 25, lead_time_days: 4, notes: 'Pallet rate', is_active: true },
      { option: null, supplier_id: s2, cost: 61, is_preferred: false, currency: 'EUR', moq: null, lead_time_days: null, notes: null, is_active: true },
    ])
    expect(await db.queryOne('SELECT supplier_id FROM products WHERE id = $1', [id])).toEqual({ supplier_id: s1 })
  })

  it('what was typed under Channels stays through the draft and its publishing', async () => {
    const channel = (id: string) => db.queryOne('SELECT is_draft, standard_attributes, variant_axis, sub_variant_axis FROM products WHERE id = $1', [id])
    const typed = { standard_attributes: JSON.stringify({ item_type_keyword: 'sharpener', handle_material: 'steel', made_up: 'x' }), variant_axis: 'size', sub_variant_axis: '' }
    const stored = { standard_attributes: { item_type_keyword: 'sharpener', handle_material: 'steel' }, variant_axis: 'size', sub_variant_axis: null }
    const price = { base_price: '118', mrp: '150' }
    expect(await channel(await save({ ...price, ...typed }))).toEqual({ is_draft: false, ...stored })
    expect(await channel(await save(price))).toEqual({ is_draft: false, standard_attributes: {}, variant_axis: null, sub_variant_axis: null })

    const id = await save({ ...price, ...typed, intent: 'draft' })
    expect(await channel(id)).toEqual({ is_draft: true, ...stored })
    const { updateProduct } = await import('@admin/app/(admin)/admin/products/[id]/edit/actions')
    const publish = new FormData()
    for (const [k, v] of Object.entries({ ...price, name: `Sharpener ${tag}`, category_id: category, gst_percentage: '18', weight_grams: '500', package_type: 'flat_poly_m', intent: 'publish', _no_redirect: '1' })) publish.set(k, v)
    expect(await updateProduct(id, publish)).toMatchObject({ ok: true })
    expect(await channel(id)).toEqual({ is_draft: false, ...stored })
  })

  it('suppliers of two options, each with its preferred one', async () => {
    const { getStoreRegion } = await import('@/lib/region/store-region-server')
    const currency = (await getStoreRegion()).currency
    const option = { price: '118', mrp: '150', price_ex_gst: '100', weight_grams: '500', package_type: 'flat_poly_m' }
    const id = await save({
      has_variants: 'true',
      variant_type: 'Size',
      // One with a SKU typed in the form, one without: its supplier rows name the option.
      variants_json: JSON.stringify([
        { ...option, variant_name: 'A5', sku: `A5-${tag}` },
        { ...option, variant_name: 'B5' },
      ]),
      supplier_id: '',
      product_suppliers_json: JSON.stringify([
        { supplier_id: s1, unit_cost: '40', is_preferred: false, moq: '10', lead_time_days: '5', notes: 'Carton of 10', currency: 'EUR', variant_sku: `A5-${tag}` },
        { supplier_id: s2, unit_cost: '38', is_preferred: true, variant_sku: `a5-${tag}` },
        { supplier_id: s1, unit_cost: '41', is_preferred: true, variant_name: 'B5' },
        // The product's own rows and a sub-variant's count only once there are none / one.
        { supplier_id: s2, unit_cost: '39', is_preferred: true },
        { supplier_id: s1, unit_cost: '12', is_preferred: true, variant_name: 'B5', sub_variant_name: 'Red' },
      ]),
    })
    expect(await supplierRows(id)).toEqual([
      { option: 'A5', supplier_id: s2, cost: 38, is_preferred: true, currency, moq: null, lead_time_days: null, notes: null, is_active: true },
      { option: 'A5', supplier_id: s1, cost: 40, is_preferred: false, currency: 'EUR', moq: 10, lead_time_days: 5, notes: 'Carton of 10', is_active: true },
      { option: 'B5', supplier_id: s1, cost: 41, is_preferred: true, currency, moq: null, lead_time_days: null, notes: null, is_active: true },
    ])
    expect(
      await db.queryMany('SELECT variant_name, supplier_id FROM product_variants WHERE product_id = $1 ORDER BY variant_name', [id])
    ).toEqual([
      { variant_name: 'A5', supplier_id: s2 },
      { variant_name: 'B5', supplier_id: s1 },
    ])
    const { sku, supplier_id } = (await db.queryOne<{ sku: string; supplier_id: string | null }>('SELECT sku, supplier_id FROM products WHERE id = $1', [id]))!
    expect(supplier_id).toBeNull()
    // A typed SKU stays, a missing one is made from the product's.
    expect(await db.queryMany('SELECT sku FROM product_variants WHERE product_id = $1 ORDER BY variant_name', [id])).toEqual([{ sku: `A5-${tag}` }, { sku: `${sku}-B5` }])
  })

  it('refuses an option SKU another product has, before saving anything', async () => {
    const taken = { price: '118', mrp: '150', price_ex_gst: '100', variant_name: 'C5', sku: `A5-${tag}` }
    const { id, result } = await post({ name: `Taken ${tag}`, category_id: category, gst_percentage: '18', intent: 'draft', has_variants: 'true', variants_json: JSON.stringify([taken]) })
    expect(result).toMatchObject({ error: expect.stringContaining(`A5-${tag}`) })
    expect(await db.queryOne('SELECT 1 FROM products WHERE id = $1', [id])).toBeNull()
  })

  it('saved again before it is published, a typed option SKU stays and one made from the product follows it', async () => {
    const option = { price: '118', mrp: '150', price_ex_gst: '100', weight_grams: '500', package_type: 'flat_poly_m' }
    const base = { has_variants: 'true', variant_type: 'Size', intent: 'draft', category_id: category, gst_percentage: '18' }
    const id = await save({ ...base, sku: `OLD-${tag}`, variants_json: JSON.stringify([{ ...option, variant_name: 'A5', sku: `OWN-${tag}` }, { ...option, variant_name: 'B5' }]) })
    const stored = () => db.queryMany<{ id: string; sku: string; variant_name: string }>('SELECT id, sku, variant_name FROM product_variants WHERE product_id = $1 ORDER BY variant_name', [id])
    const [own, made] = await stored()
    expect([own.sku, made.sku]).toEqual([`OWN-${tag}`, `OLD-${tag}-B5`.toUpperCase()])
    for (const n of [1, 2]) await db.query('INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name) VALUES ($1, $2, $3, $4)', [id, made.id, n === 1 ? `${made.sku}-RULED` : `SUB-${tag}`, n === 1 ? 'Ruled' : 'Plain'])
    const { updateProduct } = await import('@admin/app/(admin)/admin/products/[id]/edit/actions')
    const fd = new FormData()
    const variants = [{ ...option, ...own }, { ...option, ...made, variant_name: 'B6' }, { ...option, id: 'temp-1', variant_name: 'C7', sku: '' }]
    for (const [k, v] of Object.entries({ ...base, name: `Pad ${tag}`, sku: `NEW-${tag}`, _no_redirect: '1', variants_json: JSON.stringify(variants) })) fd.set(k, v)
    expect(await updateProduct(id, fd)).toMatchObject({ ok: true })
    const product = `NEW-${tag}`.toUpperCase()
    expect((await stored()).map(v => v.sku)).toEqual([`OWN-${tag}`, `${product}-B6`, `${product}-C7`])
    expect((await db.queryMany('SELECT sku FROM product_sub_variants WHERE product_id = $1 ORDER BY sub_variant_name', [id])).map(s => s.sku)).toEqual([`SUB-${tag}`, `${product}-B6-RULED`])
  })

  it('stores FAQs, services and media', async () => {
    const [image, video] = [randomUUID(), randomUUID()]
    const id = await save({
      base_price: '118',
      mrp: '150',
      _faqs: JSON.stringify([
        { question: 'Does it drill concrete?', answer: 'Yes, in hammer mode.' },
        { question: '', answer: 'An answer without a question is dropped.' },
      ]),
      _addons: JSON.stringify([{ kind: 'service', name: 'Wall mounting', price: '299', gst_rate: '18' }]),
      _media: JSON.stringify({
        items: [
          { id: image, kind: 'image', url: 'https://cdn.example.test/p/drill.jpg', is_primary: true, sort_order: 0 },
          { id: video, kind: 'video', url: 'https://cdn.example.test/p/drill.mp4', sort_order: 1 },
        ],
      }),
    })
    expect(await db.queryMany('SELECT question, answer, published FROM product_faqs WHERE product_id = $1', [id])).toEqual([
      { question: 'Does it drill concrete?', answer: 'Yes, in hammer mode.', published: true },
    ])
    expect(
      await db.queryMany('SELECT kind, name, price::float8 AS price, is_active FROM product_addons WHERE product_id = $1', [id])
    ).toEqual([{ kind: 'service', name: 'Wall mounting', price: 299, is_active: true }])
    expect(
      await db.queryMany('SELECT id, kind, is_primary FROM product_media WHERE root_product_id = $1 ORDER BY sort_order', [id])
    ).toEqual([
      { id: image, kind: 'image', is_primary: true },
      { id: video, kind: 'video', is_primary: false },
    ])
    // The image tables follow the media, as the storefront still reads them.
    expect(await db.queryMany('SELECT id, is_primary FROM product_images WHERE product_id = $1', [id])).toEqual([
      { id: image, is_primary: true },
    ])
  })

  it('refuses a service it cannot store, before saving anything', async () => {
    const { id, result } = await post({
      name: `Bad service ${tag}`,
      category_id: category,
      base_price: '118',
      intent: 'draft',
      _addons: JSON.stringify([{ kind: 'service', name: 'Mounting', price: '-5' }]),
    })
    expect(result).toEqual({ error: 'Mounting: enter a price of 0 or more' })
    expect(await db.queryOne('SELECT id FROM products WHERE id = $1', [id])).toBeNull()
  })

  it('a product with only a name, price and category keeps every other default', async () => {
    const { id, result } = await post({ name: `Plain ${tag}`, category_id: category, base_price: '118', intent: 'draft' })
    expect(result).toMatchObject({ ok: true })
    expect(
      await db.queryOne(
        `SELECT name, base_price::float8 AS price, category_id, is_draft, barcode, specifications, extra_delivery_days, is_cod_allowed,
                handling_days, condition, sort_order, shipping_class, is_searchable, tax_class, inclusive_tax, is_subscription,
                subscription_intervals, inventory_sync, low_stock_threshold, stock_status, perishable, supplier_id
           FROM products WHERE id = $1`,
        [id]
      )
    ).toEqual({
      name: `Plain ${tag}`,
      price: 118,
      category_id: category,
      is_draft: true,
      barcode: null,
      specifications: null,
      extra_delivery_days: 0,
      is_cod_allowed: false,
      handling_days: 2,
      condition: 'new',
      sort_order: 0,
      shipping_class: 'standard',
      is_searchable: true,
      tax_class: 'standard',
      inclusive_tax: false,
      is_subscription: false,
      subscription_intervals: [],
      inventory_sync: false,
      low_stock_threshold: null,
      stock_status: 'In Stock',
      perishable: false,
      supplier_id: null,
    })
    expect(await counts(id)).toEqual({ suppliers: 0, faqs: 0, services: 0, media: 0 })
  })

  it('abroad: no GST rate, the price as typed, and the tax fields', async () => {
    const { invalidateStoreRegionCache } = await import('@/lib/region/store-region-server')
    const keys = ['store_country', 'store_currency']
    const before = await db.queryMany<{ key: string; value: string | null }>('SELECT key, value FROM site_settings WHERE key = ANY($1)', [keys])
    const setting = (key: string, value: string) =>
      db.query('INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value])
    try {
      await setting('store_country', 'DE')
      await setting('store_currency', 'EUR')
      invalidateStoreRegionCache()
      const id = await save({ base_price: '118', mrp: '150', gst_percentage: '18', tax_class: 'reduced', inclusive_tax: 'true' })
      expect(
        await db.queryOne(
          `SELECT gst_percentage::float8 AS rate, base_price::float8 AS price, price_ex_gst::float8 AS ex, mrp_ex_gst::float8 AS mrp_ex,
                  tax_class, inclusive_tax
             FROM products WHERE id = $1`,
          [id]
        )
      ).toEqual({ rate: 0, price: 118, ex: 118, mrp_ex: 150, tax_class: 'reduced', inclusive_tax: true })
    } finally {
      await db.query('DELETE FROM site_settings WHERE key = ANY($1)', [keys])
      for (const r of before) await setting(r.key, r.value ?? '')
      invalidateStoreRegionCache()
    }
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
