// @vitest-environment node
//
// DB-backed (jeffi_test): the invoices overview of a store abroad reads its own tax (tax_amount, tax_lines), not
// India's three GST columns, so "Tax collected" and "By tax rate" have figures. Each case runs in a rolled-back transaction.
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

describe.skipIf(!API_DB_ENABLED)('invoices overview abroad (real DB)', () => {
  let c: PoolClient
  const tag = uniqueSuffix()
  const sql = async (text: string, params?: unknown[]) => (await c.query(text, params)).rows
  const lines = (...l: [number, number, number][]) => JSON.stringify(l.map(([rate, taxable, amount]) => ({ name: `VAT ${rate}%`, rate, taxable, amount })))

  beforeAll(() => requireTestDb())
  beforeEach(async () => {
    const db = await import('@/lib/shared/db')
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query('TRUNCATE orders, cash_sales CASCADE')
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
    ;(await import('@/lib/region/store-region-server')).invalidateStoreRegionCache()
  })
  afterAll(endPool)

  it('counts the VAT of orders and counter sales, per rate with the delivery in it', async () => {
    await sql(`DELETE FROM site_settings WHERE key IN ('store_country', 'store_currency', 'store_time_zone')`)
    await sql(`INSERT INTO site_settings (key, value) VALUES ('store_country', 'DE'), ('store_currency', 'EUR'), ('store_time_zone', 'Europe/Berlin')`)
    ;(await import('@/lib/region/store-region-server')).invalidateStoreRegionCache()
    await sql(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, taxable_amount, tax_amount, tax_lines, source, invoice_number, invoice_date)
       VALUES ($1, 'delivered', 'paid', 200, 231.83, 204.90, 26.93, $2::jsonb, 'online', $1, NOW())`,
      [`TAX-${tag}`, lines([19, 104.9, 19.93], [7, 100, 7])]
    )
    await sql(
      `INSERT INTO cash_sales (sale_number, subtotal, total_amount, taxable_amount, tax_amount, tax_lines, status, payment_status, invoice_number, invoice_date)
       VALUES ($1, 50, 59.5, 50, 9.5, $2::jsonb, 'completed', 'paid', $1, NOW())`,
      [`CS-${tag}`, lines([19, 50, 9.5])]
    )
    const [{ today }] = await sql(`SELECT to_char((NOW() AT TIME ZONE (SELECT public.store_tz()))::date, 'YYYY-MM-DD') AS today`)
    const { loadInvoiceOverview } = await import('@/lib/overviews/invoices')
    const d = await loadInvoiceOverview({ from: today, to: today })
    expect(d.kpis.current.gst).toBeCloseTo(36.43, 2)
    expect(d.byRate.map(r => [r.rate, Number(r.taxable.toFixed(2)), Number(r.gst.toFixed(2))])).toEqual([
      [7, 100, 7],
      [19, 154.9, 29.43],
    ])
  })

  it("keeps India's GST columns, whatever tax_amount holds", async () => {
    await sql(`DELETE FROM site_settings WHERE key IN ('store_country', 'store_currency', 'store_time_zone')`)
    ;(await import('@/lib/region/store-region-server')).invalidateStoreRegionCache()
    const [o] = await sql(
      `INSERT INTO orders (order_number, status, payment_status, subtotal, total_amount, taxable_amount, cgst_amount, sgst_amount, tax_amount, source, invoice_number, invoice_date)
       VALUES ($1, 'delivered', 'paid', 118, 118, 100, 9, 9, 99, 'online', $1, NOW()) RETURNING id`,
      [`GST-${tag}`]
    )
    await sql(
      `INSERT INTO order_items (order_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount, cgst_amount, sgst_amount)
       VALUES ($1, 'Walk Bolt', 1, 118, 118, 18, 100, 9, 9)`,
      [o.id]
    )
    const [{ today }] = await sql(`SELECT to_char((NOW() AT TIME ZONE (SELECT public.store_tz()))::date, 'YYYY-MM-DD') AS today`)
    const { loadInvoiceOverview } = await import('@/lib/overviews/invoices')
    const d = await loadInvoiceOverview({ from: today, to: today })
    expect(d.kpis.current.gst).toBe(18)
    expect(d.byRate.map(r => [r.rate, r.taxable, r.gst])).toEqual([[18, 100, 18]])
  })
})
