// @vitest-environment node
//
// DB-backed (jeffi_test): the HSN summary of the GST returns counts in the unit of its UQC. Three boxes of ten pencils
// are 30 pieces, not 3, on an order and at the counter, where stock and Finance count the same. An order billed apart to
// a registered buyer is supplied in that buyer's state. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const tx = vi.hoisted(() => ({ client: null as PoolClient | null }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  return {
    ...real,
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? (await tx.client.query(sql, params)).rows : real.queryMany(sql, params)),
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await tx.client.query(sql, params)).rows[0] ?? null) : real.queryOne(sql, params)),
  }
})

describe.skipIf(!API_DB_ENABLED)('HSN summary in pieces (real DB)', () => {
  let c: PoolClient
  const tag = uniqueSuffix()
  const sql = async <T extends Record<string, unknown>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('counts 3 boxes of 10 as 30, and a line sold by the piece as it is', async () => {
    const { loadGstInvoices, buildHsnSummary } = await import('@/lib/gst/returns')
    const [p] = await sql<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price) VALUES ($1, $1, $1, 22) RETURNING id`, [`hsn-pencil-${tag}`])
    const [o] = await sql<{ id: string }>(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, taxable_amount, cgst_amount, sgst_amount, source, invoice_number, invoice_date)
       VALUES ($1, 'confirmed', 'paid', 720, 720, 642.86, 38.57, 38.57, 'business', $1, NOW()) RETURNING id`,
      [`HSN-${tag}`]
    )
    const line = (qty: number, unit: string | null, factor: number | null, taxable: number) =>
      sql(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, hsn_code, gst_rate, taxable_amount, sold_unit, sold_unit_factor)
         VALUES ($1, $2, 'Walk Pencil HB', $3, 22, $4, '9609', 12, $4, $5, $6)`,
        [o.id, p.id, qty, taxable, unit, factor]
      )
    await line(3, 'box', 10, 589.29)
    await line(5, null, null, 53.57)
    const [{ today }] = await sql<{ today: string }>(`SELECT to_char((NOW() AT TIME ZONE (SELECT public.store_tz()))::date, 'YYYY-MM-DD') AS today`)
    const mine = (await loadGstInvoices(today, today)).filter(i => i.invoice_number === `HSN-${tag}`)
    expect(buildHsnSummary(mine).map(h => [h.hsnCode, h.qty])).toEqual([['9609', 35]])
  })

  const today = async () =>
    (await sql<{ today: string }>(`SELECT to_char((NOW() AT TIME ZONE (SELECT public.store_tz()))::date, 'YYYY-MM-DD') AS today`))[0].today

  it('counts boxes sold at the counter in pieces too, by the unit typed or else the default one', async () => {
    const { loadGstInvoices, buildHsnSummary } = await import('@/lib/gst/returns')
    const [p] = await sql<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price) VALUES ($1, $1, $1, 22) RETURNING id`, [`hsn-ctr-${tag}`])
    const [kg] = await sql<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price) VALUES ($1, $1, $1, 90) RETURNING id`, [`hsn-kg-${tag}`])
    await sql(
      `INSERT INTO product_units (product_id, unit, factor, is_base, dimension) VALUES ($1, 'pcs', 1, true, 'count'), ($1, 'BOX', 10, false, 'count'),
              ($2, 'kg', 1, true, 'weight'), ($2, 'bag', 25, false, 'count')`,
      [p.id, kg.id]
    )
    const [s] = await sql<{ id: string }>(
      `INSERT INTO cash_sales (sale_number, invoice_number, subtotal, total_amount, taxable_amount, cgst_amount, sgst_amount)
       VALUES ($1, $1, 720, 720, 642.86, 38.57, 38.57) RETURNING id`,
      [`CTR-${tag}`]
    )
    const line = (product: string, qty: number, unit: string | null, hsn: string) =>
      sql(
        `INSERT INTO cash_sale_items (sale_id, product_id, product_name, quantity, unit_price, total_price, hsn_code, gst_rate, taxable_amount, buy_unit)
         VALUES ($1, $2, 'Walk Pencil HB', $3, 22, 100, $5, 12, 100, $4)`,
        [s.id, product, qty, unit, hsn]
      )
    await line(p.id, 3, 'box', '9609')
    await line(p.id, 5, null, '9609')
    // Sold by weight, its default unit: the quantity stands.
    await line(kg.id, 2, null, '1006')
    const day = await today()
    const mine = (await loadGstInvoices(day, day)).filter(i => i.invoice_number === `CTR-${tag}`)
    expect(buildHsnSummary(mine).map(h => [h.hsnCode, h.qty])).toEqual([['9609', 35], ['1006', 2]])
  })

  it('counts a counter line as stock and Finance do, also in a unit smaller than a piece: three halves are 1.5', async () => {
    const { loadGstInvoices, buildHsnSummary } = await import('@/lib/gst/returns')
    const { counterCost } = await import('@/lib/finance/money-back')
    const { resolveLineUnit } = await import('@/lib/orders/inventory-deduct')
    // A piece costs the store one rupee, so the cost is the number of pieces.
    const [p] = await sql<{ id: string }>(`INSERT INTO products (name, slug, sku, base_price, cost_price) VALUES ($1, $1, $1, 40, 1) RETURNING id`, [`hsn-loaf-${tag}`])
    await sql(
      `INSERT INTO product_units (product_id, unit, factor, is_base, dimension)
       VALUES ($1, 'pcs', 1, true, 'count'), ($1, 'half', 0.5, false, 'count'), ($1, 'TRAY', 12, false, 'count')`,
      [p.id]
    )
    const pieces: [string | null, number, number][] = [['half', 3, 1.5], ['tray', 2, 24], ['unit', 4, 4], [null, 5, 5]]
    for (const [i, [unit, qty, expected]] of pieces.entries()) {
      const no = `HALF-${tag}-${i}`
      const [s] = await sql<{ id: string }>(
        `INSERT INTO cash_sales (sale_number, invoice_number, subtotal, total_amount, taxable_amount) VALUES ($1, $1, 120, 120, 114.29) RETURNING id`,
        [no]
      )
      await sql(
        `INSERT INTO cash_sale_items (sale_id, product_id, product_name, quantity, unit_price, total_price, hsn_code, gst_rate, taxable_amount, buy_unit)
         VALUES ($1, $2, 'Loaf', $3, 40, 120, '1905', 5, 114.29, $4)`,
        [s.id, p.id, qty, unit]
      )
      const day = await today()
      const mine = (await loadGstInvoices(day, day)).filter(inv => inv.invoice_number === no)
      const [{ cost }] = await sql<{ cost: string }>(`SELECT ${counterCost('$1::uuid')} AS cost`, [s.id])
      const stock = await resolveLineUnit(c, { product_id: p.id, quantity: qty, buy_unit: unit }, { defaultUnitFallback: true })
      expect([unit, buildHsnSummary(mine)[0].qty, Number(cost), stock.baseQty]).toEqual([unit, expected, expected, expected])
    }
  })

  it("supplies an order billed apart to a registered buyer in that buyer's state, else where the goods go", async () => {
    const { loadGstInvoices } = await import('@/lib/gst/returns')
    const SHIP = { full_name: 'Ravi Kumar', phone: '9000000001', address_line1: '4 Lake View Road', city: 'Mysuru', state: 'Karnataka', postal_code: '570001' }
    const BILL = { ...SHIP, full_name: 'Asha Traders', address_line1: '4 Mount Road', city: 'Chennai', state: 'Tamil Nadu', postal_code: '600002' }
    const order = async (no: string, billing: object, gstin: string | null) => {
      const [o] = await sql<{ id: string }>(
        `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, taxable_amount, igst_amount, source, invoice_number, invoice_date,
                             shipping_address_snapshot, billing_address_snapshot, buyer_gstin)
         VALUES ($1, 'confirmed', 'paid', 118, 118, 100, 18, 'offline', $1, NOW(), $2, $3, $4) RETURNING id`,
        [no, SHIP, billing, gstin]
      )
      await sql(
        `INSERT INTO order_items (order_id, product_name, quantity, unit_price, total_price, hsn_code, gst_rate, taxable_amount)
         VALUES ($1, 'Steel rack', 1, 118, 118, '9403', 18, 100)`,
        [o.id]
      )
    }
    await order(`POS-${tag}-1`, BILL, '33AAAPS1234S1ZH')
    await order(`POS-${tag}-2`, BILL, null)
    await order(`POS-${tag}-3`, SHIP, '33AAAPS1234S1ZH')
    const day = await today()
    const places = (await loadGstInvoices(day, day))
      .filter(i => i.invoice_number.startsWith(`POS-${tag}-`))
      .map(i => [i.invoice_number.slice(-1), i.place_of_supply])
    expect(places).toEqual([['1', '33-Tamil Nadu'], ['2', '29-Karnataka'], ['3', '29-Karnataka']])
  })
})
