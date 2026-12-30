// @vitest-environment node
//
// DB-backed (jeffi_test): the admin's search finds an order by its parcel's number, a counter sale by its receipt
// number, CS number or customer and a request for quotation by its number, each only for who may open its page.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('admin search, records by number (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let search: typeof import('@/lib/admin/search/entities').searchAdminEntities
  const tag = uniqueSuffix()
  const parcel = BigInt(`0x${tag}`).toString().padStart(16, '0')
  const ids = { order: '', boxed: '', sale: '', user: crypto.randomUUID(), rfq: '' }

  const insert = async (sql: string, params: unknown[]) => (await db.queryOne<{ id: string }>(`${sql} RETURNING id`, params as any[]))!.id
  const hits = async (q: string, scopes: string[] = ['orders:read', 'invoices:read', 'business_rfqs:read']) =>
    Object.fromEntries((await search(q, 'super_admin', scopes)).map(g => [g.type, g.items]))
  const orders = async (q: string) => (await hits(q)).orders?.map(i => i.id) ?? []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    search = (await import('@/lib/admin/search/entities')).searchAdminEntities
    const order = (no: string, awb: string | null) =>
      insert(`INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, customer_name, awb_number) VALUES ($1, 'shipped', 'paid', 10, 10, 'Asha', $2)`, [`${tag}-${no}`, awb])
    ids.order = await order('a', parcel)
    ids.boxed = await order('b', null)
    for (const [n, awb] of [`JDA${parcel}`, `JDB${parcel}`].entries())
      await db.query(`INSERT INTO order_packages (order_id, package_no, awb_number) VALUES ($1, $2, $3)`, [ids.boxed, n + 1, awb])
    ids.sale = await insert(
      `INSERT INTO cash_sales (sale_number, invoice_number, customer_name, subtotal, total_amount) VALUES ($1, $2, $3, 10, 10)`,
      [`CS-${tag}`, `TSB/${tag}/011`, `Zephyrine ${tag}`]
    )
    await db.query(`INSERT INTO users (id, email, first_name, last_name, user_type) VALUES ($1, $2, 'Ravi', 'K', 'business')`, [ids.user, `rfq-${tag}@jeffi.test`])
    ids.rfq = await insert(`INSERT INTO business_rfqs (rfq_number, user_id) VALUES ($1, $2)`, [`RFQ/${tag}/3`, ids.user])
  })

  afterAll(async () => {
    await db.query(`DELETE FROM business_rfqs WHERE id = $1`, [ids.rfq])
    await db.query(`DELETE FROM users WHERE id = $1`, [ids.user])
    await db.query(`DELETE FROM cash_sales WHERE id = $1`, [ids.sale])
    await db.query(`DELETE FROM order_packages WHERE order_id = $1`, [ids.boxed])
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [[ids.order, ids.boxed]])
    await endPool()
  })

  it("an order by its parcel's number: whole, its beginning from 6 characters, or typed with blanks", async () => {
    expect(await orders(parcel)).toEqual([ids.order])
    expect(await orders(parcel.slice(0, 6))).toContain(ids.order)
    expect(await orders(parcel.replace(/(.{4})/g, '$1 '))).toEqual([ids.order])
    expect(await orders(parcel.slice(0, 5))).not.toContain(ids.order)
    expect(await orders(parcel.slice(3))).not.toContain(ids.order)
  })

  it("an order of several boxes by any box's number, in small letters too", async () => {
    expect(await orders(`JDA${parcel}`)).toEqual([ids.boxed])
    expect(await orders(`jdb${parcel}`)).toEqual([ids.boxed])
  })

  it('a counter sale by receipt number, CS number and customer', async () => {
    for (const q of [`TSB/${tag}/011`, `CS-${tag}`, `zephyrine ${tag}`])
      expect((await hits(q)).cash_sales, q).toEqual([
        { id: ids.sale, label: `TSB/${tag}/011`, sublabel: `Zephyrine ${tag}`, href: `/admin/cash-sale/${ids.sale}/view` },
      ])
  })

  it('a request for quotation by its number', async () => {
    expect((await hits(`RFQ/${tag}/3`)).business_rfqs).toEqual([
      { id: ids.rfq, label: `RFQ/${tag}/3`, sublabel: 'Ravi K', href: `/admin/business/rfqs/${ids.rfq}/view` },
    ])
  })

  it('gives each only to who may open its page', async () => {
    expect(Object.keys(await hits(parcel, ['invoices:read']))).toEqual([])
    expect(Object.keys(await hits(`CS-${tag}`, ['orders:read', 'business_rfqs:read']))).toEqual([])
    expect(Object.keys(await hits(`RFQ/${tag}/3`, ['quotations:read', 'invoices:read']))).toEqual([])
  })
})
