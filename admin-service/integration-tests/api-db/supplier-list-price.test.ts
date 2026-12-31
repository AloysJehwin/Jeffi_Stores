// @vitest-environment node
//
// DB-backed (jeffi_test): a supplier's list price and discount give the buying price, for a product, an option and a
// sub-option. The cost price follows it until goods are received, and a price somebody typed stays.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { keptListPriceSql } from '@jeffi/api-contracts/src/list-price'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/shared/google-sheets', () => ({ syncProductToSheet: vi.fn(async () => {}) }))
vi.mock('@/lib/merchant/sync', () => ({ syncProductToMerchant: vi.fn(async () => {}) }))
vi.mock('@/lib/amazon/sync', () => ({ syncProductToAmazon: vi.fn(async () => {}) }))

describe.skipIf(!API_DB_ENABLED)("a supplier's list price (real DB)", () => {
  let db: typeof import('@/lib/shared/db')
  let drafts: typeof import('@/lib/catalog/product-draft')
  let catalogue: any
  let link: any
  let sid = ''
  const tag = uniqueSuffix()
  const [supplier, other] = [randomUUID(), randomUUID()]
  const products: string[] = []

  const product = async (name: string, over: { variants?: boolean; cost?: number } = {}) => {
    const id = randomUUID()
    products.push(id)
    await db.query(
      `INSERT INTO products (id, name, slug, sku, base_price, price_ex_gst, gst_percentage, has_variants, is_active, cost_price)
       VALUES ($1, $2, $3, $3, 118, 100, 18, $4, true, $5)`,
      [id, `${tag} ${name}`, `${tag}-${name}`, over.variants ?? false, over.cost ?? null]
    )
    return id
  }
  const costOf = async (id: string, table: 'products' | 'product_variants' = 'products') => {
    const r = await db.queryOne<{ cost_price: string | null }>(`SELECT cost_price FROM ${table} WHERE id = $1`, [id])
    return r?.cost_price == null ? null : Number(r.cost_price)
  }
  const links = async (productId: string) =>
    (
      await db.queryMany<any>(
        `SELECT supplier_id, variant_id, sub_variant_id, unit_cost::float8, list_price::float8, discount_pct::float8, gst_inclusive
           FROM product_suppliers WHERE product_id = $1 AND is_active ORDER BY unit_cost`,
        [productId]
      )
    ).map(r => ({ ...r }))
  const params = (more: object = {}) => ({ params: Promise.resolve({ id: supplier, ...more }) })
  const add = async (leaf: object, price: object) => {
    const res: Response = await catalogue.POST(await apiRequest('POST', `http://localhost/api/admin/suppliers/${supplier}/catalogue`, { sid, body: { ...leaf, ...price } }), params())
    return { status: res.status, body: await res.json() }
  }
  const edit = async (psId: string, body: object) => {
    const res: Response = await link.PATCH(await apiRequest('PATCH', `http://localhost/api/admin/suppliers/${supplier}/catalogue/${psId}`, { sid, body }), params({ psId }))
    return { status: res.status, body: await res.json() }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    drafts = await import('@/lib/catalog/product-draft')
    catalogue = await import('@admin/app/api/(admin)/admin/suppliers/[id]/catalogue/route')
    link = await import('@admin/app/api/(admin)/admin/suppliers/[id]/catalogue/[psId]/route')
    ;({ sid } = await makeAdminSession(await import('@/lib/auth/auth-sessions'), FIXTURES.adminId, ['*'], 'administrator'))
    for (const [id, name] of [[supplier, 'Lister'], [other, 'Other']]) await db.query('INSERT INTO suppliers (id, name) VALUES ($1, $2)', [id, `${name} ${tag}`])
  })
  afterAll(async () => {
    if (db) {
      await db.query(`DELETE FROM grns WHERE supplier_id = $1`, [supplier]).catch(() => {})
      await db.query(`DELETE FROM purchase_orders WHERE supplier_id = $1`, [supplier]).catch(() => {})
      await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [products])
      await db.query('DELETE FROM suppliers WHERE id = ANY($1::uuid[])', [[supplier, other]])
      await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId])
    }
    await endPool()
  })

  const publish = async (id: string, product_suppliers: object[]) => {
    await db.query('INSERT INTO product_drafts (product_id, fields) VALUES ($1, $2::jsonb)', [id, JSON.stringify({ product_suppliers })])
    await drafts.publishProductDraft(id)
  }
  const row = (list_price: string, discount_pct: string) => ({ supplier_id: supplier, unit_cost: '0', list_price, discount_pct, gst_inclusive: false, is_preferred: true })

  it('publishes them for a product', async () => {
    const id = await product('Tape')
    await publish(id, [row('100', '40'), { supplier_id: other, unit_cost: '118', gst_inclusive: true, is_preferred: false }])
    expect(await links(id)).toEqual([
      expect.objectContaining({ variant_id: null, sub_variant_id: null, unit_cost: 60, list_price: 100, discount_pct: 40 }),
      // The mark "GST included" of a price typed as such is kept.
      expect.objectContaining({ supplier_id: other, unit_cost: 118, list_price: null, gst_inclusive: true }),
    ])
    expect(await costOf(id)).toBe(60)
  })

  it('publishes them for an option and a sub-option', async () => {
    const id = await product('Hose', { variants: true })
    const [long, short, red] = [`${tag}-20M`, `${tag}-10M`, `${tag}-20M-RED`]
    const variant = async (sku: string) =>
      (await db.queryOne<{ id: string }>(`INSERT INTO product_variants (product_id, sku, variant_name, price, price_ex_gst, is_active, sub_variant_type_on) VALUES ($1, $2, $2, 118, 100, true, $3) RETURNING id`, [id, sku, sku === long]))!.id
    const [longId, shortId] = [await variant(long), await variant(short)]
    const sub = (await db.queryOne<{ id: string }>(
      `INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, price_ex_gst, is_active) VALUES ($1, $2, $3, 'Red', 118, 100, true) RETURNING id`,
      [id, longId, red]
    ))!.id
    await publish(id, [{ ...row('200', '45'), variant_sku: short }, { ...row('0.4725', '42.5'), variant_sku: long, sub_variant_name: 'Red' }])
    expect(await links(id)).toEqual([
      expect.objectContaining({ variant_id: null, sub_variant_id: sub, unit_cost: 0.27, list_price: 0.4725, discount_pct: 42.5 }),
      expect.objectContaining({ variant_id: shortId, sub_variant_id: null, unit_cost: 110, list_price: 200, discount_pct: 45 }),
    ])
    expect(await costOf(shortId, 'product_variants')).toBe(110)
    // A sub-option has no cost price of its own, and the option above it doesn't take one from it.
    expect(await costOf(longId, 'product_variants')).toBeFalsy()
  })

  it('says beside it what the product, the option and the sub-option sell for without GST', async () => {
    const plain = await product('Rope')
    const id = await product('Chain', { variants: true })
    const variant = async (sku: string, price: number, ex: number | null, subs: boolean) =>
      (await db.queryOne<{ id: string }>(`INSERT INTO product_variants (product_id, sku, variant_name, price, price_ex_gst, is_active, sub_variant_type_on) VALUES ($1, $2, $2, $3, $4, true, $5) RETURNING id`, [id, sku, price, ex, subs]))!.id
    const thin = await variant(`${tag}-THIN`, 59, null, false)
    const thick = await variant(`${tag}-THICK`, 236, 200, true)
    const sub = (await db.queryOne<{ id: string }>(
      `INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, price_ex_gst, is_active) VALUES ($1, $2, $3, 'Zinc', 354, 300, true) RETURNING id`,
      [id, thick, `${tag}-THICK-Z`]
    ))!.id
    const price = { list_price: 40, discount_pct: 25 }
    for (const leaf of [{ product_id: plain }, { product_id: id, variant_id: thin }, { product_id: id, variant_id: thick, sub_variant_id: sub }]) expect((await add(leaf, price)).status).toBeLessThan(300)
    // As the supplier's page loads its price list.
    const { GET } = await import('@admin/app/api/(admin)/admin/suppliers/[id]/route')
    const res = await GET(await apiRequest('GET', `http://localhost/api/admin/suppliers/${supplier}`, { sid }), params())
    const { linkedProducts: rows } = (await res.json()) as { linkedProducts: any[] }
    const sells = Object.fromEntries([plain, thin, sub].map((leaf, i) => [['product', 'option', 'sub-option'][i], Number(rows.find(r => (r.sub_variant_id ?? r.variant_id ?? r.product_id) === leaf)?.sell_price)]))
    expect(sells).toEqual({ product: 100, option: 50, 'sub-option': 300 })
    // The product search of the window for a new line says the same.
    const { suggestPoLineItems } = await import('@/lib/admin/suggest-queries')
    const { readPoSuggestion } = await import('@/lib/purchasing/prefill')
    const found = (await suggestPoLineItems(`${tag}-TH`)).map(s => readPoSuggestion(s.id))
    expect(found.map(f => [f.sub_variant_id || f.variant_id, f.sell_price]).sort()).toEqual([[thin, 50], [sub, 300]].sort())
  })

  it('moves the cost price along with the discount until goods are received', async () => {
    const id = await product('Drill')
    const made = await add({ product_id: id }, { list_price: 100, discount_pct: 40, is_preferred: true })
    expect(made.status).toBeLessThan(300)
    expect(await costOf(id)).toBe(60)
    const [{ id: first }] = await db.queryMany<{ id: string }>('SELECT id FROM product_suppliers WHERE product_id = $1 AND is_active', [id])
    const next = await edit(first, { discount_pct: 45 })
    expect(next.body).toMatchObject({ newRow: true })
    expect(await costOf(id)).toBe(55)
    expect(await links(id)).toEqual([expect.objectContaining({ unit_cost: 55, list_price: 100, discount_pct: 45 })])

    const po = randomUUID()
    const grn = randomUUID()
    await db.query(`INSERT INTO purchase_orders (id, po_number, supplier_id, status) VALUES ($1, $2, $3, 'received')`, [po, `PO-${tag}`, supplier])
    await db.query(`INSERT INTO grns (id, grn_number, po_id, supplier_id) VALUES ($1, $2, $3, $4)`, [grn, `GRN-${tag}`, po, supplier])
    await db.query(`INSERT INTO grn_items (grn_id, product_id, quantity_received, unit_cost) VALUES ($1, $2, 1, 55)`, [grn, id])
    await edit(next.body.id, { discount_pct: 50 })
    expect((await links(id))[0]).toMatchObject({ unit_cost: 50 })
    expect(await costOf(id)).toBe(55)
  })

  it('stays with a price a purchase order brings, with the discount that price gives', async () => {
    const id = await product('Glue')
    await add({ product_id: id }, { list_price: 100, discount_pct: 40 })
    const after = async (cost: number) => {
      const kept = keptListPriceSql('ps', '$2::numeric')
      return db.queryOne(`SELECT (${kept.list_price})::float8 AS list, (${kept.discount_pct})::float8 AS off FROM product_suppliers ps WHERE product_id = $1`, [id, cost])
    }
    expect(await after(58)).toEqual({ list: 100, off: 42 })
    expect(await after(120)).toEqual({ list: null, off: null })
  })

  it('never replaces a cost price somebody typed', async () => {
    const id = await product('Saw', { cost: 72 })
    await add({ product_id: id }, { list_price: 100, discount_pct: 40, is_preferred: true })
    expect(await costOf(id)).toBe(72)
  })
})
