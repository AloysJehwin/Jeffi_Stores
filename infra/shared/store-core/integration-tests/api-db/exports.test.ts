// @vitest-environment node
//
// DB-backed (jeffi_test): an Indian store's sale abroad, from the marketplace order that comes in to the GST returns.
// Under a letter of undertaking it bears no tax, else IGST at the rate of each product, never CGST and SGST.
// Each case runs in a transaction that is rolled back, in months no other test writes to.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { lutYearOf } from '@jeffi/gst'
import { INDIA_REGION, zonedToday } from '@jeffi/i18n'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'
import type { NormalizedOrder } from '@/lib/marketplace/types'

// One client: the queries run one after the other.
const tx = vi.hoisted(() => ({ client: null as PoolClient | null, last: Promise.resolve() as Promise<unknown> }))
vi.mock('@/lib/shared/db', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/shared/db')>()
  const rows = (client: PoolClient, sql: string, params?: unknown[]) => {
    const run = tx.last.then(() => client.query(sql, params))
    tx.last = run.catch(() => null)
    return run.then(r => r.rows)
  }
  return {
    ...real,
    withTransaction: async (fn: (c: PoolClient) => unknown) => (tx.client ? fn(tx.client) : real.withTransaction(fn as never)),
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await rows(tx.client, sql, params))[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? rows(tx.client, sql, params) : real.queryMany(sql, params)),
  }
})

// The switch is cached between the cases; the store sits in Tamil Nadu.
vi.mock('@/lib/catalog/site-controls', async importOriginal => ({
  ...(await importOriginal<object>()),
  getFeatureFlags: async () => ({ gstEnabled: true }),
  getBusinessValues: async () => ({ businessStateCode: '33' }),
}))

describe.skipIf(!API_DB_ENABLED)('sales abroad of an Indian store (real DB)', () => {
  let c: PoolClient
  let n = 0
  const tag = uniqueSuffix()
  const LATHE = `lathe-${tag}`
  const BOOK = `book-${tag}`
  const sql = async <T extends Record<string, any>>(text: string, params?: unknown[]) => (await c.query<T>(text, params)).rows
  const setting = (key: string, value: string) =>
    sql(`INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, value])
  const holdLetter = async (year = lutYearOf(zonedToday(INDIA_REGION.timeZone))) => {
    await setting('business_lut_number', 'AD290326012345X')
    await setting('business_lut_year', year)
  }

  /** Two lathes at 1180 (18%) and a book at 999 (5%). The tax sent with them is the buyer's country's. */
  const LINES = [
    { lineId: 'L1', sku: LATHE, quantity: 2, unitPrice: 1180, unitTax: 77 },
    { lineId: 'L2', sku: BOOK, quantity: 1, unitPrice: 999, unitTax: 12 },
  ]
  const comesIn = async (shipping: NormalizedOrder['shipping'], over: Partial<NormalizedOrder> = {}) => {
    const { upsertMarketplaceOrder } = await import('@/lib/marketplace/upsert')
    return upsertMarketplaceOrder({ channel: 'amazon', externalOrderId: `EX-${tag}-${++n}`, status: 'created', eventAt: null, shipping, lines: LINES, ...over })
  }
  const orderOf = async (id: string): Promise<Record<string, any>> => {
    const [o] = await sql(
      `SELECT export_type, export_lut_no, is_igst, total_amount::float8 AS total, tax_amount::float8 AS tax, taxable_amount::float8 AS taxable,
              cgst_amount::float8 AS cgst, sgst_amount::float8 AS sgst, igst_amount::float8 AS igst, subtotal::float8 AS subtotal,
              shipping_amount::float8 AS postage, discount_amount::float8 AS discount, shipping_address_snapshot AS address
         FROM orders WHERE id = $1`,
      [id]
    )
    const lines = await sql(
      `SELECT gst_rate::float8 AS rate, taxable_amount::float8 AS taxable, cgst_amount::float8 AS cgst, sgst_amount::float8 AS sgst, igst_amount::float8 AS igst
         FROM order_items WHERE order_id = $1 ORDER BY total_price DESC`,
      [id]
    )
    return { ...o, lines }
  }

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    c = await (await import('@/lib/shared/db')).getClient()
    await c.query('BEGIN')
    tx.client = c
    await sql(`INSERT INTO products (name, slug, sku, base_price, hsn_code, gst_percentage) VALUES ('Lathe', $1, $1, 1180, '8458', 18), ('Book', $2, $2, 999, '4901', 5)`, [LATHE, BOOK])
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  const NEW_YORK = { city: 'New York', state: 'New York', postalCode: '10001', country: 'US' }

  describe('the order as it comes in', () => {
    it('bears IGST at the rate of each product, inside its price, without a letter of undertaking', async () => {
      const o = await orderOf((await comesIn(NEW_YORK)).orderId)
      expect(o).toMatchObject({ export_type: 'igst', export_lut_no: null, is_igst: true, total: 3359, tax: 407.57, taxable: 2951.43, cgst: 0, sgst: 0, igst: 407.57 })
      expect(o.lines).toEqual([
        { rate: 18, taxable: 2000, cgst: 0, sgst: 0, igst: 360 },
        { rate: 5, taxable: 951.43, cgst: 0, sgst: 0, igst: 47.57 },
      ])
      expect(o.address).toMatchObject({ country: 'US', country_code: 'US' })
    })

    it('bears no tax under the letter, whose number it keeps', async () => {
      await holdLetter()
      const o = await orderOf((await comesIn(NEW_YORK)).orderId)
      expect(o).toMatchObject({ export_type: 'lut', export_lut_no: 'AD290326012345X', is_igst: true, total: 3359, tax: 0, taxable: 3359, cgst: 0, sgst: 0, igst: 0 })
      expect(o.lines).toEqual([
        { rate: 0, taxable: 2360, cgst: 0, sgst: 0, igst: 0 },
        { rate: 0, taxable: 999, cgst: 0, sgst: 0, igst: 0 },
      ])
    })

    it('taxes the delivery charge with the goods, each part at the rate of its line', async () => {
      const o = await orderOf((await comesIn(NEW_YORK, { total: 3859 })).orderId)
      // 500 on 3359: 351.30 with the lathes (18%), 148.70 with the book (5%).
      expect(o.lines).toEqual([
        { rate: 18, taxable: 2297.71, cgst: 0, sgst: 0, igst: 413.59 },
        { rate: 5, taxable: 1093.05, cgst: 0, sgst: 0, igst: 54.65 },
      ])
      expect(o).toMatchObject({ total: 3859, postage: 500, discount: 0, igst: 468.24, tax: 468.24, taxable: 3390.76, subtotal: 2890.76 })

      await holdLetter()
      expect(await orderOf((await comesIn(NEW_YORK, { total: 3859 })).orderId)).toMatchObject({ total: 3859, postage: 500, igst: 0, taxable: 3859, subtotal: 3359 })
    })

    it('takes a discount off the value, and leaves a line of no known product untaxed', async () => {
      const lines = [...LINES, { lineId: 'L3', sku: `nobody-${tag}`, quantity: 1, unitPrice: 641, unitTax: 9 }]
      const o = await orderOf((await comesIn(NEW_YORK, { lines, total: 3600 })).orderId)
      // 400 off 4000 is a tenth of each: 2124 and 899.10; the 576.90 of the unknown line have no rate.
      expect(o.lines.map((l: any) => [l.taxable, l.igst])).toEqual([[1800, 324], [856.29, 42.81]])
      expect(o).toMatchObject({ total: 3600, postage: 0, discount: 400, igst: 366.81, taxable: 3233.19, subtotal: 3633.19 })
    })

    it('is taxed by the country, not by a state abroad that is called like one of ours', async () => {
      const o = await orderOf((await comesIn({ city: 'Lahore', state: 'Punjab', postalCode: '54000', country: 'Pakistan' })).orderId)
      expect(o).toMatchObject({ export_type: 'igst', igst: 407.57, cgst: 0, sgst: 0 })
    })

    it('leaves a sale inside India as it was, letter or not', async () => {
      await holdLetter()
      const o = await orderOf((await comesIn({ city: 'Chennai', state: 'Tamil Nadu', postalCode: '600001', country: 'IN' })).orderId)
      // The tax a marketplace sends for a sale at home is GST: 2 x 77 + 12.
      expect(o).toMatchObject({ export_type: null, export_lut_no: null, is_igst: false, tax: 166, taxable: 3193, cgst: 83, sgst: 83, igst: 0 })
      expect(o.lines.map((l: any) => l.rate)).toEqual([18, 5])
      expect(o.address).toEqual({ city: 'Chennai', state: 'Tamil Nadu', postal_code: '600001', country: 'IN' })
    })

    it('keeps its terms when units are cancelled after the letter ran out', async () => {
      const taxed = await comesIn(NEW_YORK, { externalOrderId: `EX-${tag}-taxed` })
      await holdLetter()
      const free = await comesIn(NEW_YORK, { externalOrderId: `EX-${tag}-free` })
      await holdLetter('2001-02')
      const cancelled = LINES.map(l => (l.sku === BOOK ? { ...l, status: 'cancelled' as const } : l))
      await comesIn(NEW_YORK, { externalOrderId: `EX-${tag}-taxed`, lines: cancelled })
      await comesIn(NEW_YORK, { externalOrderId: `EX-${tag}-free`, lines: cancelled })
      expect(await orderOf(taxed.orderId)).toMatchObject({ export_type: 'igst', total: 2360, tax: 360, taxable: 2000, cgst: 0, sgst: 0, igst: 360 })
      expect(await orderOf(free.orderId)).toMatchObject({ export_type: 'lut', export_lut_no: 'AD290326012345X', total: 2360, tax: 0, taxable: 2360, igst: 0 })
    })

    it('keeps its value and its delivery charge on later events, converted at the rate of another day', async () => {
      const externalOrderId = `EX-${tag}-later`
      const { orderId } = await comesIn(NEW_YORK, { externalOrderId, total: 3859 })
      await comesIn(NEW_YORK, { externalOrderId, total: 3901.5, status: 'accepted' })
      expect(await orderOf(orderId)).toMatchObject({ total: 3859, igst: 468.24, taxable: 3390.76 })
      // The book is called off: the lathes stay, and the 500 for the parcel.
      await comesIn(NEW_YORK, { externalOrderId, total: 2679, status: 'accepted', lines: [LINES[0], { ...LINES[1], status: 'cancelled' }] })
      expect(await orderOf(orderId)).toMatchObject({ total: 2860, postage: 500, taxable: 2423.73, igst: 436.27, cgst: 0, sgst: 0 })
    })

    it('judges a marketplace record afresh whose order is gone', async () => {
      const externalOrderId = `EX-${tag}-gone`
      const first = await comesIn(NEW_YORK, { externalOrderId })
      await sql(`DELETE FROM orders WHERE id = $1`, [first.orderId])
      const again = await comesIn(NEW_YORK, { externalOrderId, status: 'accepted' })
      expect(again.orderId).not.toBe(first.orderId)
      expect(await orderOf(again.orderId)).toMatchObject({ export_type: 'igst', igst: 407.57 })
    })
  })

  it('has its invoice and e-invoice from the store, the exporter; the rest stays with the marketplace', async () => {
    const { marketplaceRefusalFor } = await import('@/lib/marketplace/order-guard')
    const abroad = (await comesIn(NEW_YORK)).orderId
    const home = (await comesIn({ city: 'Chennai', state: 'Tamil Nadu', postalCode: '600001', country: 'IN' })).orderId
    for (const kind of ['invoice', 'einvoice'] as const) {
      expect(await marketplaceRefusalFor(abroad, kind)).toBeNull()
      expect(await marketplaceRefusalFor(home, kind)).toMatch(/Amazon handles/)
    }
    for (const kind of ['refund', 'customer_mail', 'status'] as const) expect(await marketplaceRefusalFor(abroad, kind)).toMatch(/This is an? Amazon order/)
  })

  describe('the GST returns', () => {
    const MARCH = ['2031-03-01', '2031-03-31'] as const
    const APRIL = ['2031-04-01', '2031-04-30'] as const
    const returns = () => import('@/lib/gst/returns')
    /** The order gets its invoice, on this day of March 2031. */
    const invoiced = async (id: string, no: string, day: number, over = '') => {
      await sql(`UPDATE orders SET invoice_number = $2, invoice_date = $3::timestamptz, status = 'delivered', payment_status = 'paid'${over} WHERE id = $1`, [id, `${no}-${tag}`, `2031-03-${day}T08:00:00+05:30`])
      return id
    }
    /** One with IGST and its shipping bill, one under the letter, and a sale to Karnataka: 3859 each for the exports. */
    const threeSales = async () => {
      const taxed = await invoiced((await comesIn(NEW_YORK, { total: 3859 })).orderId, 'EXP1', 10, `, export_port_code = 'INMAA1', export_shipping_bill_no = '1234567', export_shipping_bill_date = '2031-03-12'`)
      await holdLetter()
      const free = await invoiced((await comesIn(NEW_YORK, { total: 3859 })).orderId, 'EXP2', 11)
      const home = await invoiced((await comesIn({ city: 'Bengaluru', state: 'Karnataka', postalCode: '560001', country: 'IN' }, { lines: [{ ...LINES[0], quantity: 1, unitTax: 180 }] })).orderId, 'HOME', 12)
      return { taxed, free, home }
    }

    it('hold them in table 6A and 3.1(b) alone, to the paisa, and in the totals and the HSN summary', async () => {
      await threeSales()
      const { getGstr1, getGstr3b } = await returns()
      const one = await getGstr1(...MARCH)
      expect(one.table6a.map(({ invoiceNumber, invoiceDate: _, ...r }) => ({ no: invoiceNumber.split('-')[0], ...r }))).toEqual([
        { no: 'EXP1', exportType: 'WPAY', invoiceValue: 3859, portCode: 'INMAA1', shippingBillNo: '1234567', shippingBillDate: '2031-03-12', rate: 5, taxable: 1093.05, igst: 54.65 },
        { no: 'EXP1', exportType: 'WPAY', invoiceValue: 3859, portCode: 'INMAA1', shippingBillNo: '1234567', shippingBillDate: '2031-03-12', rate: 18, taxable: 2297.71, igst: 413.59 },
        { no: 'EXP2', exportType: 'WOPAY', invoiceValue: 3859, portCode: null, shippingBillNo: null, shippingBillDate: null, rate: 0, taxable: 3859, igst: 0 },
      ])
      expect([...one.b2b, ...one.b2c].map(r => [r.invoice_number, r.place_of_supply])).toEqual([[`HOME-${tag}`, '29-Karnataka']])
      expect(one.summary).toMatchObject({ totalInvoices: 3, b2bCount: 0, b2cCount: 1, exportCount: 2, totalTaxable: 8249.76, totalIgst: 648.24, totalCgst: 0, totalTax: 648.24, totalInvoiceValue: 8898 })
      expect(one.hsnSummary.map(h => [h.hsnCode, h.gstRate, h.taxableVal, h.igstAmt]).sort()).toEqual([
        ['4901', 0, 1147.7, 0],
        ['4901', 5, 1093.05, 54.65],
        ['8458', 0, 2711.3, 0],
        ['8458', 18, 3297.71, 593.59],
      ])

      const three = await getGstr3b(...MARCH)
      expect(three.table31.outwardTaxable).toEqual({ taxableValue: 1000, integratedTax: 180, centralTax: 0, stateTax: 0, cess: 0 })
      expect(three.table31.zeroRated).toEqual({ taxableValue: 7249.76, integratedTax: 468.24, cess: 0 })
      expect(three.table32.supplies).toEqual([{ gstRate: 18, taxableValue: 1000, igst: 180 }])
      expect(three.table6.igst.tax).toBe(648.24)
      expect(three.summary).toMatchObject({ totalInvoices: one.summary.totalInvoices, totalTaxable: one.summary.totalTaxable, totalTax: one.summary.totalTax })
      expect(three.summary.byGstRate.map(r => [r.gstRate, !!r.exported, r.taxable, r.igst])).toEqual([
        [0, true, 3859, 0],
        [5, true, 1093.05, 54.65],
        [18, false, 1000, 180],
        [18, true, 2297.71, 413.59],
      ])
    })

    it('list what went back on one in the month it went back, as an export with its own tax', async () => {
      const { taxed, home } = await threeSales()
      for (const [id, amount] of [[taxed, 3859], [home, 590]] as const)
        await sql(
          `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response) VALUES ($1, 'card', 'razorpay', $2, 3859, 'refunded', $3)`,
          [id, `pay_${id}`, JSON.stringify({ partial_refunds: [{ id: `rf_${id}`, amount, purpose: 'refund', at: '2031-04-05T10:00:00Z' }] })]
        )
      const april = await (await returns()).getGstr1(...APRIL)
      expect(april.refunds.map(r => [r.invoice_number.split('-')[0], r.amount, r.export_type ?? null, r.lines.map(l => [l.rate, l.taxable, l.cgst, l.igst])]).sort()).toEqual([
        ['EXP1', 3859, 'igst', [[5, 1093.05, 0, 54.65], [18, 2297.71, 0, 413.59]]],
        ['HOME', 590, null, [[18, 500, 0, 90]]],
      ])
      expect(april.table6a).toEqual([])
    })
  })
})
