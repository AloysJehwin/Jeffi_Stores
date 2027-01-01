// @vitest-environment node
//
// DB-backed (jeffi_test): an invoice changed in the document service keeps the rows of its lines, so what hangs on them
// (digital titles, paid services, returns, option changes) stays. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const tx = vi.hoisted(() => ({ client: null as PoolClient | null }))
vi.mock('@jeffi/tenancy', async importOriginal => ({
  ...(await importOriginal<typeof import('@jeffi/tenancy')>()),
  query: async (sql: string, params?: any[]) => tx.client!.query(sql, params),
  queryMany: async (sql: string, params?: any[]) => (await tx.client!.query(sql, params)).rows,
  queryOne: async (sql: string, params?: any[]) => (await tx.client!.query(sql, params)).rows[0] ?? null,
  // A route that throws undoes its own writes, as its transaction does.
  withTransaction: async (fn: (c: PoolClient) => Promise<unknown>) => {
    await tx.client!.query('SAVEPOINT route')
    try {
      return await fn(tx.client!)
    } catch (e) {
      await tx.client!.query('ROLLBACK TO SAVEPOINT route')
      throw e
    }
  },
}))
vi.mock('../../../../../document-service/src/lib/site-controls', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../document-service/src/lib/site-controls')>()),
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: true }),
  getBusinessValues: async () => ({ businessStateCode: '29' }),
}))
vi.mock('../../../../../document-service/src/lib/store-region', async importOriginal => ({
  ...(await importOriginal<typeof import('../../../../../document-service/src/lib/store-region')>()),
  getStoreRegion: async () => (await import('@jeffi/i18n')).INDIA_REGION,
}))

const HANGING = ['vault_entitlements', 'order_item_addons', 'return_request_items', 'variant_change_requests'] as const
type Hanging = (typeof HANGING)[number]

describe.skipIf(!API_DB_ENABLED)('an invoice keeps the rows of its lines (real DB)', () => {
  let c: PoolClient
  let n = 0
  const tag = uniqueSuffix()
  const rowsOf = async (sql: string, params: unknown[] = []) => (await c.query(sql, params)).rows
  const add = async (table: string, cols: Record<string, unknown>): Promise<string> => {
    const names = Object.keys(cols)
    return (await rowsOf(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, Object.values(cols)))[0].id
  }

  interface Line { product_id: string | null; variant_id: string | null; name: string; price: number; qty: number; id: string }
  const product = async (name: string, stock: number, digital = false) => {
    const sku = `keep-${tag}-${n++}`
    const id = await add('products', { sku, slug: sku, name, base_price: 100, inventory_quantity: stock, is_digital: digital })
    await add('product_units', { product_id: id, unit: 'pc', factor: 1, is_base: true })
    return id
  }
  const invoice = async (lines: { product_id: string | null; variant_id?: string; name: string; price: number; qty: number; digital?: boolean }[]) => {
    const number = `KEEP-${tag}-${n++}`
    const id = await add('orders', {
      order_number: number, invoice_number: number, source: 'offline', status: 'delivered', payment_status: 'paid', paid_via: 'cash',
      customer_name: 'Ravi Kumar', subtotal: 0, total_amount: 0,
    })
    const saved: Line[] = []
    for (const l of lines)
      saved.push({
        ...l,
        variant_id: l.variant_id ?? null,
        id: await add('order_items', {
          order_id: id, product_id: l.product_id, variant_id: l.variant_id ?? null, product_name: l.name, quantity: l.qty, unit_price: l.price,
          mrp: l.price, total_price: l.price * l.qty, buy_unit: 'pc', is_digital: !!l.digital,
        }),
      })
    const { deductOrderStock } = await import('../../../../../document-service/src/lib/inventory-deduct')
    await deductOrderStock(id, {}, c as any)
    return { id, lines: saved }
  }
  const hang: Record<Hanging, (orderId: string, l: Line) => Promise<unknown>> = {
    vault_entitlements: (order_id, l) => add('vault_entitlements', { order_id, order_item_id: l.id, product_id: l.product_id, user_id: FIXTURES.customerId }),
    order_item_addons: (order_id, l) =>
      add('order_item_addons', { order_id, order_item_id: l.id, kind: 'warranty', name: 'Two more years', quantity: 1, unit_price: 118, total_price: 118 }),
    return_request_items: async (order_id, l) =>
      add('return_request_items', {
        return_request_id: await add('return_requests', { order_id, type: 'return', reason: 'damaged' }),
        order_item_id: l.id, product_id: l.product_id, quantity: 1, unit_price: l.price, refund_amount: l.price,
      }),
    variant_change_requests: (order_id, l) =>
      add('variant_change_requests', { order_id, order_item_id: l.id, old_unit_price: 1, new_unit_price: 1, price_diff: 0, settlement_type: 'none', status: 'applied' }),
  }
  /** The lines each of the four tables points at. */
  const hanging = async (orderId: string) => {
    const at = {} as Record<Hanging, string[]>
    for (const t of HANGING)
      at[t] = (await rowsOf(`SELECT h.order_item_id AS id FROM ${t} h JOIN order_items i ON i.id = h.order_item_id WHERE i.order_id = $1 ORDER BY 1`, [orderId])).map(r => r.id)
    return at
  }
  const linesOf = (orderId: string) =>
    rowsOf(`SELECT id, product_name AS name, quantity::float AS qty, unit_price::float AS price, is_digital FROM order_items WHERE order_id = $1 ORDER BY created_at, id`, [orderId])
  const stock = async (table: 'products' | 'product_variants', id: string) =>
    (await rowsOf(`SELECT inventory_quantity::float AS n FROM ${table} WHERE id = $1`, [id]))[0].n

  type Route = (req: any, ctx: any) => Promise<Response>
  const ask = async (route: Route, id: string, body: unknown = {}) => {
    const { NextRequest } = await import('../../../../../document-service/src/next')
    const req = new NextRequest('http://doc/x', { method: 'PATCH', body: JSON.stringify(body) })
    req.claims = { internal: true, tenantId: 't', adminId: FIXTURES.adminId, role: 'admin', scopes: ['invoices:read', 'invoices:write'] } as any
    const res = await route(req, { params: Promise.resolve({ id }) })
    return { status: res.status, ...(await res.json()) }
  }
  // What the form sends: a saved line with its id, one just typed with an id of the page's own.
  const typed = (l: Omit<Line, 'id'> & { id?: string; disc?: number }) => ({
    product_id: l.product_id, variant_id: l.variant_id, product_name: l.name, unit_price: l.price, quantity: l.qty, gst_rate: 18,
    discount_pct: l.disc ?? 0, buy_unit: 'pc', temp_id: l.id ?? 'k3x9',
  })
  const body = (items: unknown[]) => ({ customerName: 'Ravi Kumar', state: 'Karnataka', paymentMode: 'cash', items })
  const edit = async (id: string, items: unknown[]) =>
    ask((await import('../../../../../document-service/src/admin/invoices/edit')).PATCH, id, body(items))

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    c = await (await import('@/lib/shared/db')).getClient()
    await c.query('BEGIN')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  /** A course the customer opens online, a drill with all four hanging on it, and plain screws. */
  const sold = async () => {
    const [course, drill, screws] = [await product('Course', 5, true), await product('Drill', 10), await product('Screws', 20)]
    const inv = await invoice([
      { product_id: course, name: 'Course', price: 590, qty: 1, digital: true },
      { product_id: drill, name: 'Drill', price: 1180, qty: 2 },
      { product_id: screws, name: 'Screws', price: 118, qty: 3 },
    ])
    await hang.vault_entitlements(inv.id, inv.lines[0])
    for (const t of HANGING) await hang[t](inv.id, inv.lines[1])
    return { ...inv, course, drill, screws }
  }

  it('a line deleted takes along everything that hangs on it: the links a store’s database has', async () => {
    const inv = await sold()
    await c.query(`DELETE FROM order_items WHERE order_id = $1`, [inv.id])
    for (const t of HANGING) expect(await rowsOf(`SELECT 1 FROM ${t} WHERE order_item_id = ANY($1::uuid[])`, [inv.lines.map(l => l.id)]), t).toEqual([])
  })

  it.each([
    ['the form names its lines', (l: Line) => l],
    ['a page without their ids', ({ id: _, ...l }: Line) => l],
  ])('another price and quantity keep every line and what hangs on it: %s', async (_, sent) => {
    const inv = await sold()
    const before = await hanging(inv.id)
    expect(before.vault_entitlements).toHaveLength(2)
    const [course, drill, screws] = inv.lines
    const res = await edit(inv.id, [sent({ ...course, price: 472 }), sent({ ...drill, qty: 3 }), sent({ ...screws, qty: 1 })].map(typed))
    expect(res.status).toBe(200)
    expect(await hanging(inv.id)).toEqual(before)
    expect(res.savedItemIds).toEqual(inv.lines.map(l => ({ product_id: l.product_id, variant_id: null, order_item_id: l.id })))
    expect(await linesOf(inv.id)).toEqual([
      { id: course.id, name: 'Course', qty: 1, price: 472, is_digital: true },
      { id: drill.id, name: 'Drill', qty: 3, price: 1180, is_digital: false },
      { id: screws.id, name: 'Screws', qty: 1, price: 118, is_digital: false },
    ])
    // One drill more left, two screws came back; a digital line holds no stock.
    expect([await stock('products', inv.course), await stock('products', inv.drill), await stock('products', inv.screws)]).toEqual([5, 7, 19])
  })

  it('totals, taxes and stock come out as they did when the lines were written anew', async () => {
    const [drill, screws, tape] = [await product('Drill', 10), await product('Screws', 20), await product('Tape', 4)]
    const inv = await invoice([
      { product_id: drill, name: 'Drill', price: 1180, qty: 2 },
      { product_id: screws, name: 'Screws', price: 118, qty: 3 },
      { product_id: null, name: 'Freight', price: 100, qty: 1 },
    ])
    const res = await edit(inv.id, [
      typed({ ...inv.lines[0], qty: 3 }),
      typed({ ...inv.lines[1], qty: 2, disc: 10 }),
      typed({ product_id: tape, variant_id: null, name: 'Tape', price: 59, qty: 4 }),
    ])
    expect(res.status).toBe(200)
    const [o] = await rowsOf(
      `SELECT subtotal::float, taxable_amount::float AS taxable, cgst_amount::float AS cgst, sgst_amount::float AS sgst, igst_amount::float AS igst,
              tax_amount::float AS tax, total_amount::float AS total, status, payment_status FROM orders WHERE id = $1`,
      [inv.id]
    )
    expect(o).toEqual({ subtotal: 3988.4, taxable: 3380, cgst: 304.2, sgst: 304.2, igst: 0, tax: 608.4, total: 3988.4, status: 'delivered', payment_status: 'paid' })
    expect(
      await rowsOf(
        `SELECT product_name AS name, quantity::float AS qty, total_price::float AS total, taxable_amount::float AS taxable, cgst_amount::float AS cgst,
                tax_amount::float AS tax, discount_pct::float AS pct, discount_amount::float AS disc
           FROM order_items WHERE order_id = $1 ORDER BY created_at, id`,
        [inv.id]
      )
    ).toEqual([
      { name: 'Drill', qty: 3, total: 3540, taxable: 3000, cgst: 270, tax: 540, pct: 0, disc: 0 },
      { name: 'Screws', qty: 2, total: 212.4, taxable: 180, cgst: 16.2, tax: 32.4, pct: 10, disc: 20 },
      { name: 'Tape', qty: 4, total: 236, taxable: 200, cgst: 18, tax: 36, pct: 0, disc: 0 },
    ])
    expect([await stock('products', drill), await stock('products', screws), await stock('products', tape)]).toEqual([7, 18, 0])
    const moves = await rowsOf(
      `SELECT product_id AS p, transaction_type AS type, quantity_change::float AS qty FROM inventory_transactions
        WHERE reference_type = 'order' AND reference_id = $1 ORDER BY quantity_change`,
      [inv.id]
    )
    expect(moves).toEqual([
      { p: tape, type: 'sale', qty: -4 },
      { p: screws, type: 'sale', qty: -3 },
      { p: drill, type: 'sale', qty: -2 },
      { p: drill, type: 'sale', qty: -1 },
      { p: screws, type: 'return', qty: 1 },
    ])
  })

  it('a plain line taken out goes, and its goods come back', async () => {
    const inv = await sold()
    expect((await edit(inv.id, inv.lines.slice(0, 2).map(typed))).status).toBe(200)
    expect((await linesOf(inv.id)).map(l => l.id)).toEqual(inv.lines.slice(0, 2).map(l => l.id))
    expect(await stock('products', inv.screws)).toBe(20)
  })

  it.each([
    ['vault_entitlements', /open it as a digital product/],
    ['order_item_addons', /service or warranty/],
    ['return_request_items', /returned it or asked to/],
    ['variant_change_requests', /option was changed/],
  ] as const)('a line can’t be taken out while the customer has something on it, and nothing is written: %s', async (table, why) => {
    const [drill, screws] = [await product('Drill', 10), await product('Screws', 20)]
    const inv = await invoice([
      { product_id: drill, name: 'Drill', price: 1180, qty: 2 },
      { product_id: screws, name: 'Screws', price: 118, qty: 3 },
    ])
    await hang[table](inv.id, inv.lines[1])
    const before = [await linesOf(inv.id), await hanging(inv.id)]
    const without = [typed({ ...inv.lines[0], qty: 5 })]
    const res = await edit(inv.id, without)
    expect(res).toMatchObject({ status: 409, error: expect.stringMatching(/^“Screws” can’t be taken off the invoice: /) })
    expect(res.error).toMatch(why)
    expect([await linesOf(inv.id), await hanging(inv.id)]).toEqual(before)
    expect([await stock('products', drill), await stock('products', screws)]).toEqual([8, 17])

    // Taken back, turned down or withdrawn, it no longer holds the line. A paid service stays paid.
    if (table === 'order_item_addons') return
    await c.query(
      {
        vault_entitlements: `UPDATE vault_entitlements SET status = 'revoked' WHERE order_id = $1`,
        return_request_items: `UPDATE return_requests SET status = 'rejected' WHERE order_id = $1`,
        variant_change_requests: `UPDATE variant_change_requests SET status = 'cancelled' WHERE order_id = $1`,
      }[table],
      [inv.id]
    )
    expect((await edit(inv.id, without)).status).toBe(200)
    expect((await linesOf(inv.id)).map(l => l.name)).toEqual(['Drill'])
  })

  it('another option on a line keeps its row and its service, not the batch and parcel of the option before', async () => {
    const mug = await product('Mug', 0)
    const option = (name: string) => add('product_variants', { product_id: mug, variant_name: name, sku: `keep-${tag}-${name}`, inventory_quantity: 10 })
    const [blue, red] = [await option('Blue'), await option('Red')]
    const inv = await invoice([{ product_id: mug, variant_id: blue, name: 'Mug', price: 118, qty: 2 }])
    await hang.order_item_addons(inv.id, inv.lines[0])
    await c.query(`UPDATE order_items SET weight_grams = 400, package_type = 'box' WHERE order_id = $1`, [inv.id])
    expect((await edit(inv.id, [typed({ ...inv.lines[0], variant_id: red })])).status).toBe(200)
    expect(await rowsOf(`SELECT id, variant_id, weight_grams, package_type FROM order_items WHERE order_id = $1`, [inv.id])).toEqual([
      { id: inv.lines[0].id, variant_id: red, weight_grams: null, package_type: null },
    ])
    expect((await hanging(inv.id)).order_item_addons).toEqual([inv.lines[0].id])
    expect([await stock('product_variants', blue), await stock('product_variants', red)]).toEqual([10, 8])
  })

  it('lines print in the order staff see them, with a product swapped in the middle', async () => {
    const inv = await invoice(['A', 'B', 'C'].map(name => ({ product_id: null, name, price: 118, qty: 1 })))
    const [a, b, last] = inv.lines
    const tape = await product('Tape', 4)
    // The form keeps the line's id while staff pick another product for it.
    expect((await edit(inv.id, [typed(a), typed({ ...b, product_id: tape, name: 'Tape' }), typed(last)])).status).toBe(200)
    const after = await linesOf(inv.id)
    expect(after.map(l => l.name)).toEqual(['A', 'Tape', 'C'])
    expect([after[0].id, after[2].id]).toEqual([a.id, last.id])
    expect(after[1].id).not.toBe(b.id)
    expect((await edit(inv.id, [typed(last), typed(a)])).status).toBe(200)
    expect((await linesOf(inv.id)).map(l => l.id)).toEqual([last.id, a.id])
  })

  it('a published correction keeps them too, and is refused when it drops a line the customer has something on', async () => {
    const inv = await sold()
    const before = await hanging(inv.id)
    const { POST: amend } = await import('../../../../../document-service/src/admin/invoices/amendment-draft')
    const { PATCH: save } = await import('../../../../../document-service/src/admin/invoices/draft')
    const { POST: publish } = await import('../../../../../document-service/src/admin/invoices/publish')
    expect((await ask(amend, inv.id)).status).toBeLessThan(300)
    const draft = (await rowsOf(`SELECT id FROM orders WHERE draft_of_id = $1`, [inv.id]))[0].id
    const [course, drill] = inv.lines

    expect((await ask(save, draft, body([typed(drill)]))).status).toBe(200)
    const refused = await ask(publish, draft)
    expect(refused).toMatchObject({ status: 409, error: expect.stringMatching(/^“Course” can’t be taken off the invoice: .*digital product/) })
    expect((await linesOf(inv.id)).map(l => l.id)).toEqual(inv.lines.map(l => l.id))

    expect((await ask(save, draft, body([typed(course), typed({ ...drill, qty: 1 })]))).status).toBe(200)
    expect((await ask(publish, draft)).status).toBe(200)
    expect((await linesOf(inv.id)).map(l => [l.id, l.qty])).toEqual([[course.id, 1], [drill.id, 1]])
    expect(await hanging(inv.id)).toEqual(before)
    expect(await stock('products', inv.screws)).toBe(20)
  })
})
