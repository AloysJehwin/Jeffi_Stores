// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): a supplier's products. What was bought from them is on the list by itself,
// the rest a person adds; one taken off stays off, whatever is ordered later, until a person adds it again.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

type Leaf = { product_id: string; variant_id?: string; sub_variant_id?: string }

describe.skipIf(!API_DB_ENABLED)("a supplier's products (real DB)", () => {
  let db: typeof import('@/lib/shared/db')
  let route: any
  let catalogue: any
  let sid = ''
  let narrow = ''
  let supplier = ''
  let anvil: Leaf, bolt: Leaf, chisel: Leaf, drill: Leaf, ebook: Leaf, retired: Leaf, tee: Leaf, red: Leaf, blueM: Leaf
  let blue = ''
  let n = 0
  const tag = uniqueSuffix()
  const products: string[] = []
  const orders: string[] = []

  const id = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params))!.id
  const product = async (name: string, over: { variants?: boolean; active?: boolean; digital?: boolean } = {}): Promise<Leaf> => {
    const made = await id(
      `INSERT INTO products (name, slug, sku, base_price, has_variants, is_active, is_digital) VALUES ($1, $2, $3, 100, $4, $5, $6)`,
      [`${tag} ${name}`, `${tag}-${name.toLowerCase()}`, `${tag}-${name}`, over.variants ?? false, over.active ?? true, over.digital ?? false]
    )
    products.push(made)
    return { product_id: made }
  }
  const keys = (l: Leaf) => [l.product_id, l.variant_id ?? null, l.sub_variant_id ?? null]
  /** One piece each at these prices; `link` = false for an order from before orders wrote the supplier's link. */
  const order = async (day: string, status: string, lines: [Leaf, number][], link = true) => {
    const no = `PO-${tag}-${++n}`
    const po = await id(`INSERT INTO purchase_orders (po_number, supplier_id, status, order_date) VALUES ($1, $2, $3, $4)`, [no, supplier, status, day])
    orders.push(po)
    for (const [leaf, cost] of lines) {
      // A line keeps the parent variant under a sub-variant, a link doesn't.
      await db.query(
        `INSERT INTO purchase_order_items (po_id, product_id, variant_id, sub_variant_id, product_name, quantity, unit_cost, total_cost)
         VALUES ($1, $2, $3, $4, 'x', 1, $5, $6)`,
        [po, leaf.product_id, leaf.sub_variant_id ? blue : (leaf.variant_id ?? null), leaf.sub_variant_id ?? null, cost, cost]
      )
      if (!link) continue
      // As document-service does for each line (po/list.ts).
      await db.query(
        `UPDATE product_suppliers SET is_active = false WHERE product_id = $1 AND variant_id IS NOT DISTINCT FROM $2::uuid
           AND sub_variant_id IS NOT DISTINCT FROM $3::uuid AND supplier_id = $4 AND is_active = true`,
        [...keys(leaf), supplier]
      )
      await db.query(
        `INSERT INTO product_suppliers (product_id, variant_id, sub_variant_id, supplier_id, unit_cost, notes) VALUES ($1, $2, $3, $4, $5, $6)`,
        [...keys(leaf), supplier, cost, `Auto-synced from PO ${no}`]
      )
    }
  }

  const ctx = () => ({ params: Promise.resolve({ id: supplier }) })
  const call = async (method: 'GET' | 'POST' | 'DELETE', qs = '', body?: unknown, as = sid) => {
    const res: Response = await route[method](await apiRequest(method, `http://localhost/api/admin/suppliers/${supplier}/products${qs}`, { sid: as, body }), ctx())
    return { status: res.status, body: await res.json() }
  }
  const list = async (qs = '') => (await call('GET', qs)).body
  const name = (r: any) => [r.product_name, r.variant_name, r.sub_variant_name].filter(Boolean).join(' ').replace(`${tag} `, '')
  const names = async (qs = '') => (await list(qs)).rows.map(name)
  const leafQs = (l: Leaf) => `?${new URLSearchParams(l)}`

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    route = await import('@admin/app/api/(admin)/admin/suppliers/[id]/products/route')
    catalogue = await import('@admin/app/api/(admin)/admin/suppliers/[id]/catalogue/route')
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))
    ;({ sid: narrow } = await makeAdminSession(auth, FIXTURES.adminId, ['dashboard:read'], 'manager'))

    supplier = await id(`INSERT INTO suppliers (name) VALUES ($1)`, [`Supplier ${tag}`])
    anvil = await product('Anvil')
    bolt = await product('Bolt')
    chisel = await product('Chisel')
    drill = await product('Drill')
    ebook = await product('Ebook', { digital: true })
    retired = await product('Retired', { active: false })
    tee = await product('Tee', { variants: true })
    const variant = (option: string) =>
      id(`INSERT INTO product_variants (product_id, sku, variant_name, price, is_active) VALUES ($1, $2, $3, 100, true)`, [tee.product_id, `${tag}-${option}`, option])
    red = { ...tee, variant_id: await variant('Red') }
    blue = await variant('Blue')
    blueM = {
      ...tee,
      sub_variant_id: await id(
        `INSERT INTO product_sub_variants (product_id, variant_id, sku, sub_variant_name, price, is_active) VALUES ($1, $2, $3, 'M', 100, true)`,
        [tee.product_id, blue, `${tag}-Blue-M`]
      ),
    }

    await order('2026-05-02', 'received', [[bolt, 40]], false)
    await order('2026-06-01', 'cancelled', [[drill, 70]], false)
    await order('2026-09-10', 'received', [[anvil, 90], [blueM, 55]])
    await order('2026-11-20', 'sent', [[anvil, 95]])
    await order('2026-11-25', 'draft', [[red, 60]])
  })
  afterAll(async () => {
    await db.query(`DELETE FROM purchase_orders WHERE id = ANY($1::uuid[])`, [orders]).catch(() => {})
    await db.query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [products]).catch(() => {})
    if (supplier) await db.query(`DELETE FROM suppliers WHERE id = $1`, [supplier]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('is closed without a session and to an admin without the inventory', async () => {
    const items = [{ product_id: chisel.product_id }]
    for (const [as, status] of [['', 401], [narrow, 403]] as const) {
      expect((await call('GET', '', undefined, as)).status).toBe(status)
      expect((await call('POST', '', { items }, as)).status).toBe(status)
      expect((await call('DELETE', leafQs(anvil), undefined, as)).status).toBe(status)
    }
  })

  it('has what was bought by itself, with the last price and date, orders without a link too', async () => {
    const { rows, total } = await list()
    expect(rows.map((r: any) => [name(r), r.origin, r.last_bought_price, r.last_bought_on])).toEqual([
      ['Anvil', 'bought', 95, '2026-11-20'],
      ['Bolt', 'bought', 40, '2026-05-02'],
      ['Tee Blue M', 'bought', 55, '2026-09-10'],
      ['Tee Red', 'ordered', null, null],
    ])
    expect(total).toBe(4)
    expect(await list('?count=1')).toEqual({ total: 4 })
    expect(rows[1]).toMatchObject({ id: null, unit_cost: 40 })
    expect(rows[2]).toMatchObject({ variant_id: null, sub_variant_id: blueM.sub_variant_id, line_variant_id: blue, unit_cost: 55 })
  })

  it('comes in pages, and is searched by name, option and code', async () => {
    expect(await names('?limit=2')).toEqual(['Anvil', 'Bolt'])
    expect(await names('?limit=2&page=2')).toEqual(['Tee Blue M', 'Tee Red'])
    expect(await list('?limit=2&page=9')).toMatchObject({ rows: [], total: 4 })
    expect(await list('?limit=1&q=tee')).toMatchObject({ rows: [{ sub_variant_id: blueM.sub_variant_id }], total: 2 })
    expect(await names('?q=red%20TEE')).toEqual(['Tee Red'])
    expect(await names(`?q=${tag}-blue`)).toEqual(['Tee Blue M'])
    expect(await names('?q=%25')).toEqual([])
  })

  it('offers what can be bought, option by option, and marks what is on the list', async () => {
    const { rows, total } = await list(`?pick=1&limit=50&q=${tag}&sort=name&dir=asc`)
    expect(rows.map((r: any) => [name(r), r.listed])).toEqual([
      ['Anvil', true], ['Bolt', true], ['Chisel', false], ['Drill', false], ['Tee Blue M', true], ['Tee Red', true],
    ])
    expect(total).toBe(6)
  })

  it('takes several at once, each of them once, and nothing that cannot be bought', async () => {
    expect((await call('POST', '', { items: [chisel, drill, anvil] })).body).toEqual({ success: true, added: 2 })
    expect((await call('POST', '', { items: [chisel, chisel] })).body).toEqual({ success: true, added: 0 })
    // A product with options is none itself: its options are.
    expect((await call('POST', '', { items: [ebook, retired, tee] })).status).toBe(404)
    const { rows, total } = await list()
    expect(total).toBe(6)
    expect(rows.find((r: any) => name(r) === 'Chisel')).toMatchObject({ origin: 'added', unit_cost: 0, last_bought_price: null, last_bought_on: null })
    expect(await db.queryMany(`SELECT 1 FROM product_suppliers WHERE supplier_id = $1 AND product_id = $2`, [supplier, chisel.product_id])).toHaveLength(1)
  })

  it('keeps one off that was taken off, also when it is ordered again, until a person adds it', async () => {
    expect((await call('DELETE', leafQs(anvil))).status).toBe(200)
    expect((await call('DELETE', leafQs(anvil))).status).toBe(404)
    await order('2026-12-01', 'received', [[anvil, 99]])
    expect(await names()).not.toContain('Anvil')
    const priceList = await catalogue.GET(await apiRequest('GET', `http://localhost/api/admin/suppliers/${supplier}/catalogue`, { sid }), ctx())
    expect((await priceList.json()).rows.map(name)).not.toContain('Anvil')

    expect((await call('POST', '', { items: [anvil] })).body).toEqual({ success: true, added: 1 })
    expect((await list('?q=anvil')).rows).toMatchObject([{ origin: 'added', unit_cost: 99, last_bought_price: 99, last_bought_on: '2026-12-01' }])
    await order('2026-12-05', 'received', [[anvil, 101]])
    expect((await list('?q=anvil')).rows).toMatchObject([{ origin: 'added', unit_cost: 101, last_bought_on: '2026-12-05' }])
    expect(await db.queryMany(`SELECT 1 FROM product_suppliers WHERE supplier_id = $1 AND product_id = $2 AND is_active`, [supplier, anvil.product_id])).toHaveLength(1)
  })

  it('remembers the same of a product known from older orders alone', async () => {
    expect((await call('DELETE', leafQs(bolt))).status).toBe(200)
    expect(await names()).toEqual(['Anvil', 'Chisel', 'Drill', 'Tee Blue M', 'Tee Red'])
    // The product list's search: the best match first, near ones after it.
    const [best] = (await list(`?pick=1&q=${tag}%20bolt`)).rows
    expect([name(best), best.listed]).toEqual(['Bolt', false])
    expect((await call('POST', '', { items: [bolt] })).body.added).toBe(1)
    expect((await list('?q=bolt')).rows).toMatchObject([{ origin: 'added', unit_cost: 40, last_bought_on: '2026-05-02' }])
  })

  it('suggests what sold and runs out, by the option sold', async () => {
    await db.query(
      `INSERT INTO inventory_transactions (product_id, variant_id, sub_variant_id, transaction_type, quantity_change, quantity_after)
       VALUES ($1, $2, $3, 'sale', -30, 0)`,
      [tee.product_id, blue, blueM.sub_variant_id]
    )
    const { rows } = await list('?suggested=1')
    expect(rows.map(name)).toEqual(['Tee Blue M'])
    expect(rows[0]).toMatchObject({ sold: 30, stock: 0, suggested_qty: 44 })
  })
})
