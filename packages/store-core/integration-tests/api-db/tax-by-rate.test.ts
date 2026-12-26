// @vitest-environment node
//
// DB-backed (jeffi_test): the invoices overview says what tax the store charged, per rate: abroad from the tax each paper
// keeps by name (the delivery's share in it), in India from the lines' GST; and what went back. May 2019, a month no other test sells in.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

const DAY = '2019-05-10T10:00:00Z'
const MAY = { from: '2019-05-01', to: '2019-05-31' }

describe.skipIf(!API_DB_ENABLED)('tax by rate (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  const orders: string[] = []
  let sale = ''

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const vat = (rate: number, taxable: number, amount: number) => ({ name: 'VAT', rate, taxable, amount })
    const invoice = async (n: string, total: number, taxable: number, tax: number, lines: object[] | null, status = 'confirmed') => {
      const row = await db.queryOne<{ id: string }>(
        `INSERT INTO orders (order_number, invoice_number, invoice_date, created_at, status, payment_status, source, subtotal, total_amount, taxable_amount, tax_amount, tax_lines, cgst_amount, sgst_amount)
         VALUES ($1, $1, $2, $2, $3, 'paid', 'online', $4, $4, $5, $6, $7::jsonb, $8, $8) RETURNING id`,
        [`TAX-${tag}-${n}`, DAY, status, total, taxable, tax, lines && JSON.stringify(lines), lines ? 0 : tax / 2]
      )
      orders.push(row!.id)
      return row!.id
    }
    // Goods at both rates, the delivery shared between them; a cancelled one that counts nowhere.
    await invoice('mixed', 236.7, 210, 26.7, [vat(19, 100, 19), vat(7, 110, 7.7)])
    await invoice('void', 119, 100, 19, [vat(19, 100, 19)], 'cancelled')
    const gst = await invoice('gst', 118, 100, 18, null)
    await db.query(
      `INSERT INTO order_items (order_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, cgst_amount, sgst_amount) VALUES ($1, 'x', 1, 118, 118, 18, 100, 9, 9)`,
      [gst]
    )
    sale = (await db.queryOne<{ id: string }>(
      `INSERT INTO cash_sales (sale_number, invoice_number, invoice_date, created_at, subtotal, total_amount, taxable_amount, tax_amount, tax_lines)
       VALUES ($1, $1, $2, $2, 59.5, 59.5, 50, 9.5, $3::jsonb) RETURNING id`,
      [`TAX-${tag}-till`, DAY, JSON.stringify([vat(19, 50, 9.5)])]
    ))!.id
  })

  afterAll(async () => {
    await db.query(`DELETE FROM orders WHERE id = ANY($1::uuid[])`, [orders])
    await db.query(`DELETE FROM cash_sales WHERE id = $1`, [sale])
    await endPool()
  })

  it('lists net and tax for every rate, orders and counter sales together', async () => {
    const { loadInvoiceOverview } = await import('@/lib/overviews/invoices')
    const d = await loadInvoiceOverview(MAY)
    expect(d.byRate).toEqual([
      { name: 'VAT', rate: 7, lines: 1, taxable: 110, gst: 7.7 },
      { name: null, rate: 18, lines: 1, taxable: 100, gst: 18 },
      { name: 'VAT', rate: 19, lines: 2, taxable: 150, gst: 28.5 },
    ])
    expect(d.kpis.current).toMatchObject({ invoices: 3, voided: 1, taxable: 360, gst: 54.2 })
    expect(d.series.reduce((s, p) => s + p.gst, 0)).toBeCloseTo(54.2)
  })

  it('counts what went back as refunded, not the whole invoice', async () => {
    const { loadInvoiceOverview } = await import('@/lib/overviews/invoices')
    const before = (await loadInvoiceOverview(MAY)).kpis.current
    const refunded = async (n: string, back: number) => {
      const { id } = (await db.queryOne<{ id: string }>(
        `INSERT INTO orders (order_number, invoice_number, invoice_date, created_at, status, payment_status, source, subtotal, total_amount)
         VALUES ($1, $1, $2, $2, 'returned', 'refunded', 'online', 914.80, 914.80) RETURNING id`,
        [`TAX-${tag}-${n}`, DAY]
      ))!
      orders.push(id)
      await db.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response)
         VALUES ($1, 'bank_transfer', 'bank_transfer', $2, 914.80, 'refunded', $3)`,
        [id, `BANK-${tag}-${n}`, JSON.stringify({ partial_refunds: [{ id: `ext_${n}`, amount: back, purpose: 'order_refund', at: DAY }] })]
      )
    }
    await refunded('part', 10.9)
    await refunded('all', 914.8)
    const { kpis } = await loadInvoiceOverview(MAY)
    expect(kpis.current.refundedValue - before.refundedValue).toBeCloseTo(925.7)
    // The rest of the first one stayed: paid. The three together are what was invoiced.
    expect(kpis.current.paidValue - before.paidValue).toBeCloseTo(903.9)
    expect(kpis.current.paid - before.paid).toBe(1)
    expect(kpis.current.paidValue + kpis.current.unpaidValue + kpis.current.refundedValue).toBeCloseTo(kpis.current.value)
  })

  it("adds up the counter's own tax", async () => {
    const { loadCashSaleOverview } = await import('@/lib/overviews/cash-sale')
    expect((await loadCashSaleOverview(MAY)).kpis.current).toMatchObject({ bills: 1, taxable: 50, gst: 9.5 })
  })
})
