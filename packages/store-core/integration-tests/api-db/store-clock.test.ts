// @vitest-environment node
//
// DB-backed (jeffi_test): what the database fills in on the store's clock (public.store_tz()), India's when the store
// names none: a task's due day, set by the tasks trigger, and the zone of a device the app registers without one.
// The day and month the finance reports of a store abroad book a sale on. And the net amount and the buyer the sales
// exports print, by public.store_country(). Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { buyerName, buyerTaxId, isB2b, netAmount } from '@jeffi/list-filters'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// The queries of registerDevice and of the reports run in the case's transaction, one after the other: it is one client.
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
    queryOne: async (sql: string, params?: unknown[]) => (tx.client ? ((await rows(tx.client, sql, params))[0] ?? null) : real.queryOne(sql, params)),
    queryMany: async (sql: string, params?: unknown[]) => (tx.client ? rows(tx.client, sql, params) : real.queryMany(sql, params)),
  }
})

describe.skipIf(!API_DB_ENABLED)('the store clock in the database (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let devices: typeof import('@/lib/push/devices')
  let c: PoolClient
  const tag = uniqueSuffix()
  // 22:30 UTC on 24 December: 23:30 in Berlin, 04:00 on 25 December in India.
  const dueDay = async () =>
    (
      await c.query<{ d: string }>(`INSERT INTO tasks (title, due_at) VALUES ($1, $2) RETURNING due_date::text AS d`, [
        `Due ${tag}`,
        '2026-12-24T22:30:00Z',
      ])
    ).rows[0].d
  const deviceZone = async () => {
    const token = `token-${tag}`
    await devices.registerDevice({ token, platform: 'android' }, null)
    return (await c.query<{ timezone: string }>(`SELECT timezone FROM push_devices WHERE token = $1`, [token])).rows[0].timezone
  }
  const setting = async (key: string, value: string | null) => {
    await c.query(`DELETE FROM site_settings WHERE key = $1`, [key])
    if (value) await c.query(`INSERT INTO site_settings (key, value) VALUES ($1, $2)`, [key, value])
  }
  const storeZone = (tz: string | null) => setting('store_time_zone', tz)

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    devices = await import('@/lib/push/devices')
  })
  beforeEach(async () => {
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

  it("keeps India's due day and device zone for a store that names no zone", async () => {
    await storeZone(null)
    expect(await dueDay()).toBe('2026-12-25')
    expect(await deviceZone()).toBe('Asia/Kolkata')
  })

  it('gives a store in Germany its own due day and device zone', async () => {
    await storeZone('Europe/Berlin')
    expect(await dueDay()).toBe('2026-12-24')
    expect(await deviceZone()).toBe('Europe/Berlin')
  })

  it("books a sale of New Year's night in the year the store abroad is in", async () => {
    const { getPLReport } = await import('@/lib/payments/financial')
    const { getCashflowOverview } = await import('@/lib/finance/cashflow')
    const { getReceivablesOverview } = await import('@/lib/finance/receivables')
    await c.query(`SET LOCAL TIME ZONE 'UTC'`)
    await storeZone('Europe/Berlin')
    // One paid, one not, at 23:30 UTC on 31 December: 00:30 on 1 January in Berlin.
    await c.query(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, created_at)
       VALUES ($1, 'delivered', 'paid', 'online', 100, 100, '2031-12-31T23:30:00Z'),
              ($2, 'delivered', 'unpaid', 'online', 50, 50, '2031-12-31T23:30:00Z')`,
      [`NYE-${tag}`, `NYE-${tag}-due`]
    )
    expect((await getPLReport('2032-01-01', '2032-12-31', { gst: false })).monthly.map(m => [m.month, m.revenue])).toEqual([['2032-01', 100]])
    expect((await getPLReport('2031-01-01', '2031-12-31', { gst: false })).monthly).toEqual([])
    const cash = await getCashflowOverview({ from: '2032-01-01', to: '2032-12-31' })
    expect(cash.current.cash_in).toBe(100)
    expect(cash.previous.cash_in).toBe(0)
    expect(cash.series[0]).toMatchObject({ label: '2032-01-01', cash_in: 100 })
    expect(cash.monthly.map(m => [m.month, m.cash_in])).toEqual([['2032-01', 100]])
    const due = (await getReceivablesOverview({ from: '2032-01-01', to: '2032-12-31' })).series[0]
    expect([due.label, due.d0_30 + due.d31_60 + due.d60_plus]).toEqual(['2032-01-01', 50])
  })

  it("counts an untaxed sale abroad at its total before tax, and leaves India's figure alone", async () => {
    // One sale without a tax, one with VAT of 19 inside its 119.
    const net = async () =>
      (
        await c.query<{ net: string }>(
          `SELECT (${netAmount('s')})::text AS net
             FROM (VALUES (1, NULL::jsonb, 119, 0), (2, '[]'::jsonb, 119, 100)) s(n, tax_lines, total_amount, taxable_amount) ORDER BY n`
        )
      ).rows.map(row => row.net)
    await setting('store_country', null)
    expect(await net()).toEqual(['0', '100'])
    await setting('store_country', 'DE')
    expect(await net()).toEqual(['119', '100'])
  })

  it("names a business buyer's company and tax ID from their account abroad, and an Indian order as it is", async () => {
    const { id } = (await c.query<{ id: string }>(`INSERT INTO users (email, user_type) VALUES ($1, 'business') RETURNING id`, [`buyer-${tag}@jeffi.test`])).rows[0]
    await c.query(
      `INSERT INTO business_profiles (user_id, company_name, gst_number, business_address, industry)
       VALUES ($1, 'Vogel Handel GmbH', ' DE811234567 ', 'Torstrasse 5, Berlin', 'Retail')`,
      [id]
    )
    // Their order without a tax ID, one staff typed another on, and a guest's.
    const buyers = async () =>
      (
        await c.query<{ name: string; tax_id: string | null; b2b: boolean }>(
          `SELECT ${buyerName('o')} AS name, ${buyerTaxId('o')} AS tax_id, ${isB2b('o')} AS b2b
             FROM (VALUES (1, $1::uuid, 'Lena Vogel', NULL::text), (2, $1::uuid, 'Lena Vogel', 'DE999'), (3, NULL::uuid, 'Max Weber', NULL::text))
               o(n, user_id, customer_name, buyer_gstin) ORDER BY n`,
          [id]
        )
      ).rows.map(row => [row.name, row.tax_id, row.b2b])
    await setting('store_country', null)
    expect(await buyers()).toEqual([['Lena Vogel', null, false], ['Lena Vogel', 'DE999', true], ['Max Weber', null, false]])
    await setting('store_country', 'DE')
    expect(await buyers()).toEqual([['Vogel Handel GmbH', 'DE811234567', true], ['Vogel Handel GmbH', 'DE999', true], ['Max Weber', null, false]])
  })
})
