// @vitest-environment node
//
// DB-backed (jeffi_test): what the store makes itself. The mark is saved at all three levels, a draft that says nothing
// about it keeps it, and wherever a buying price counted the goods cost nothing: profit, margins, reorder, the supplier card.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('@/lib/merchant/sync', () => ({ syncProductToMerchant: vi.fn(async () => {}) }))
vi.mock('@/lib/amazon/sync', () => ({ syncProductToAmazon: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/google-sheets', () => ({ syncProductToSheet: vi.fn(async () => {}) }))

describe.skipIf(!API_DB_ENABLED)('made by us (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let drafts: typeof import('@/lib/catalog/product-draft')
  let ops: typeof import('@admin/app/api/(admin)/admin/controls/product-ops')
  let sid = ''
  const tag = uniqueSuffix()
  const supplier = randomUUID()
  const products: string[] = []
  const orders: string[] = []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    drafts = await import('@/lib/catalog/product-draft')
    ops = await import('@admin/app/api/(admin)/admin/controls/product-ops')
    ;({ sid } = await makeAdminSession(await import('@/lib/auth/auth-sessions'), FIXTURES.adminId, ['*'], 'administrator'))
    await db.query('INSERT INTO suppliers (id, name) VALUES ($1, $2)', [supplier, `Maker ${tag}`])
  })
  afterAll(async () => {
    if (db) {
      await db.query('DELETE FROM inventory_transactions WHERE product_id = ANY($1::uuid[])', [products])
      await db.query('DELETE FROM orders WHERE id = ANY($1::uuid[])', [orders])
      await db.query('DELETE FROM products WHERE id = ANY($1::uuid[])', [products])
      await db.query('DELETE FROM suppliers WHERE id = $1', [supplier])
      await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId])
    }
    await endPool()
  })

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params))!.id
  const product = async (name: string, made = false) => {
    const id = await insert(
      `INSERT INTO products (name, slug, sku, base_price, price_ex_gst, gst_percentage, cost_price, inventory_quantity, is_active, made_by_us) VALUES ($1, $2, $2, 118, 100, 18, 60, 3, true, $3)`,
      [`${name} ${tag}`, `${name.toLowerCase()}-${tag}`, made]
    )
    products.push(id)
    return id
  }
  /** A product with the sizes S and L, L in red, each with the supplier's price. */
  const sized = async (name: string) => {
    const id = await product(name)
    await db.query('UPDATE products SET has_variants = true WHERE id = $1', [id])
    const variant = (size: string) =>
      insert(
        `INSERT INTO product_variants (product_id, sku, variant_name, price, price_ex_gst, cost_price, is_active, sub_variant_type_on) VALUES ($1, $2, $3, 118, 100, 60, true, $4)`,
        [id, `${name}-${size}-${tag}`, size, size === 'L']
      )
    const [s, l] = [await variant('S'), await variant('L')]
    const red = await insert(
      `INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, price_ex_gst, is_active) VALUES ($1, $2, $3, 'Red', 118, 100, true)`,
      [id, l, `${name}-L-RED-${tag}`]
    )
    return { id, s, l, red }
  }
  const marks = async (id: string) =>
    (await db.queryOne<{ product: boolean; options: Record<string, boolean>; subs: Record<string, boolean> }>(
      `SELECT p.made_by_us AS product,
              (SELECT jsonb_object_agg(variant_name, made_by_us) FROM product_variants WHERE product_id = p.id) AS options,
              (SELECT jsonb_object_agg(sub_variant_name, made_by_us) FROM product_sub_variants WHERE product_id = p.id) AS subs
         FROM products p WHERE p.id = $1`,
      [id]
    ))!
  const publish = async (id: string, draft: { fields?: object; variants?: object[]; sub_variants?: object[] }) => {
    await db.query('INSERT INTO product_drafts (product_id, fields, variants, sub_variants) VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb)', [
      id,
      JSON.stringify(draft.fields ?? {}),
      draft.variants ? JSON.stringify(draft.variants) : null,
      draft.sub_variants ? JSON.stringify(draft.sub_variants) : null,
    ])
    await drafts.publishProductDraft(id)
  }
  /** A sub-option's row as the form stages it once it was edited (sub-variant-prices.ts). */
  const staged = (made_by_us: boolean) => (v: Record<string, unknown>) => ({ ...v, made_by_us, _edited: true })
  const sold = async (productId: string, at: string, variant: string | null = null, sub: string | null = null) => {
    const id = await insert(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, tax_amount, created_at, invoice_date) VALUES ($1, 'delivered', 'paid', 236, 236, 36, ${at}, ${at})`,
      [`MBU-${tag}-${orders.length}`]
    )
    orders.push(id)
    await db.query(
      `INSERT INTO order_items (order_id, product_id, variant_id, sub_variant_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, tax_amount, base_quantity)
       VALUES ($1, $2, $3, $4, 'Line', 2, 118, 236, 18, 200, 36, 2)`,
      [id, productId, variant, sub]
    )
    return id
  }

  it('is published from a draft at every level, and a draft that says nothing keeps it', async () => {
    const { id, s, l, red } = await sized('Shirt')
    const rows = await db.queryMany<Record<string, unknown>>('SELECT * FROM product_variants WHERE product_id = $1 ORDER BY variant_name', [id])
    const subs = await db.queryMany<Record<string, unknown>>('SELECT * FROM product_sub_variants WHERE product_id = $1', [id])
    await publish(id, {
      fields: { made_by_us: true },
      variants: rows.map(v => ({ ...v, made_by_us: v.id === s })),
      sub_variants: subs.map(staged(true)),
    })
    expect(await marks(id)).toEqual({ product: true, options: { S: true, L: false }, subs: { Red: true } })

    const bare = ({ made_by_us: _, ...v }: Record<string, unknown>) => v
    await publish(id, { fields: { name: `Shirt again ${tag}` }, variants: rows.map(bare), sub_variants: subs.map(v => ({ ...bare(v), _edited: true })) })
    expect(await marks(id)).toEqual({ product: true, options: { S: true, L: false }, subs: { Red: true } })

    await publish(id, { fields: { made_by_us: false }, variants: rows.map(v => ({ ...v, made_by_us: v.id === l })), sub_variants: subs.map(staged(false)) })
    expect(await marks(id)).toEqual({ product: false, options: { S: false, L: true }, subs: { Red: false } })
    expect(red).toBeTruthy()
  })

  it('from Controls: yes marks the product, no clears its options too, and a rollback brings each mark back', async () => {
    const { id, s, red } = await sized('Cup')
    await db.query('UPDATE product_variants SET made_by_us = true WHERE id = $1', [s])
    await db.query('UPDATE product_sub_variants SET made_by_us = true WHERE id = $1', [red])
    const apply = (value: string) => db.withTransaction(async c => ops.applyProductOp(c, 'set_made_by_us', value, [id], { inheritToVariants: false }))

    await apply('true')
    expect(await marks(id)).toEqual({ product: true, options: { S: true, L: false }, subs: { Red: true } })
    const { snapshot } = await apply('false')
    expect(await marks(id)).toEqual({ product: false, options: { S: false, L: false }, subs: { Red: false } })
    await db.withTransaction(async c => {
      for (const [kind, list] of Object.entries(snapshot))
        for (const row of list as object[]) await ops.restoreProductUnit(c, 'set_made_by_us', { kind: kind as keyof typeof snapshot, row })
    })
    expect(await marks(id)).toEqual({ product: true, options: { S: true, L: false }, subs: { Red: true } })
    await expect(apply('maybe')).rejects.toThrow()
  })

  it('costs nothing in the finance figures, while the goods beside it cost what was paid', async () => {
    const { periodTotals } = await import('@/lib/finance/overview')
    const figures = async (year: number) => periodTotals({ from: `${year}-03-01`, to: `${year}-03-31` } as Parameters<typeof periodTotals>[0], false)
    await sold(await product('Pot', true), `'2011-03-05'`)
    expect(await figures(2011)).toMatchObject({ revenue: 236, cogs: 0, gross_profit: 236, gross_margin: 1 })

    const { id, s, l, red } = await sized('Bag')
    await db.query('UPDATE product_sub_variants SET made_by_us = true WHERE id = $1', [red])
    await sold(id, `'2012-03-05'`, l, red)
    expect(await figures(2012)).toMatchObject({ cogs: 0, gross_margin: 1 })
    await sold(id, `'2012-03-06'`, s)
    expect(await figures(2012)).toMatchObject({ cogs: 120, gross_profit: 352 })
    // Bought goods without a cost price still have no margin.
    const unknown = await product('Jar')
    await db.query('UPDATE products SET cost_price = NULL WHERE id = $1', [unknown])
    await sold(unknown, `'2013-03-05'`)
    expect(await figures(2013)).toMatchObject({ cogs: 0, gross_margin: null })
  })

  it('is never suggested for reorder, and its supplier card names no supplier', async () => {
    const [bought, made] = [await product('Rope'), await product('Candle', true)]
    for (const id of [bought, made]) {
      await db.query(`INSERT INTO inventory_transactions (product_id, transaction_type, quantity_change, quantity_after, created_at) VALUES ($1, 'sale', -5, 0, NOW() - INTERVAL '1 day')`, [id])
      await db.query(`INSERT INTO product_suppliers (product_id, supplier_id, unit_cost, currency, is_preferred) VALUES ($1, $2, 60, public.store_currency(), true)`, [id, supplier])
      await db.query('UPDATE products SET inventory_quantity = 0 WHERE id = $1', [id])
    }
    const { GET: stock } = await import('@admin/app/api/(admin)/admin/inventory/overview/route')
    const { reorder } = await (await stock(await apiRequest('GET', 'http://localhost/api/admin/inventory/overview', { sid }))).json()
    const listed = JSON.stringify(reorder)
    expect(listed).toContain(`Rope ${tag}`)
    expect(listed).not.toContain(`Candle ${tag}`)

    const { suggestedProducts } = await import('@/lib/purchasing/supplier-products')
    expect((await suggestedProducts(supplier)).map(x => x.product_name)).toEqual([`Rope ${tag}`])

    const { GET: card } = await import('@admin/app/api/(admin)/admin/products/[id]/supplier-details/route')
    const details = async (id: string) =>
      (await card(await apiRequest('GET', `http://localhost/api/admin/products/${id}/supplier-details`, { sid }), { params: Promise.resolve({ id }) })).json()
    expect(JSON.stringify((await details(bought)).suppliers)).toContain(`Maker ${tag}`)
    expect((await details(made)).suppliers).toEqual([])
  })

  it('is a filter of the product list: the product itself or any option of it', async () => {
    const { buildAttributeFilterClauses } = await import('@/lib/catalog/product-attribute-filters')
    const [plain, whole, part] = [await product('Nail'), await product('Soap', true), await sized('Belt')]
    await db.query('UPDATE product_sub_variants SET made_by_us = true WHERE id = $1', [part.red])
    const find = async (made_by_us: string) => {
      const { conditions, params } = buildAttributeFilterClauses({ made_by_us }, 2)
      const rows = await db.queryMany<{ id: string }>(`SELECT p.id FROM products p WHERE p.id = ANY($1::uuid[]) AND ${conditions.join(' AND ')}`, [[plain, whole, part.id], ...params])
      return rows.map(r => r.id).sort()
    }
    expect(await find('true')).toEqual([whole, part.id].sort())
    expect(await find('false')).toEqual([plain])
  })
})
