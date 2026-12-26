// @vitest-environment node
//
// DB-backed (jeffi_test): the HSN summary of the GST returns counts in the unit of its UQC. Three boxes of ten pencils
// are 30 pieces, not 3. Each case runs in a transaction that is rolled back.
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
})
