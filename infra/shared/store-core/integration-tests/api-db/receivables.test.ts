// @vitest-environment node
//
// DB-backed (jeffi_test): Finance → Receivables is what is owed today, whatever the period picked: one list of every open
// invoice, oldest first, those over 30 days marked overdue, and the figures beside it add up to that list. Only the
// trend chart follows the period. Each case runs in a transaction that is rolled back.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

// The overview's queries run in the case's transaction, one after the other: it is one client.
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

describe.skipIf(!API_DB_ENABLED)('receivables owed today (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let overview: typeof import('@/lib/finance/receivables').getReceivablesOverview
  let c: PoolClient
  const tag = uniqueSuffix()
  const cents = (n: number) => Math.round(n * 100)

  /** An order invoiced `days` ago (in India's zone, the store names none). */
  const invoice = (name: string, days: number, total: number, payment = 'unpaid', status = 'delivered') =>
    c.query(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, customer_name, invoice_date)
       VALUES ($1, $2, $3, 'online', $4, $4, $5, now() - make_interval(days => $6))`,
      [`RCV-${tag}-${name}`, status, payment, total, `Kunde ${name}`, days]
    )
  const mine = <T extends { order_number: string }>(rows: T[]) => rows.filter(r => r.order_number.startsWith(`RCV-${tag}-`))
  /** An open invoice for a customer as staff typed it. */
  const billed = (no: string, days: number, total: number, who: { name: string; phone?: string; gstin?: string; email?: string; user?: string }) =>
    c.query(
      `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount, customer_name, customer_phone, buyer_gstin, customer_email, user_id, invoice_date)
       VALUES ($1, 'delivered', 'unpaid', 'online', $2, $2, $3, $4, $5, $6, $7, now() - make_interval(days => $8))`,
      [`RCV-${tag}-${no}`, total, who.name, who.phone ?? null, who.gstin ?? null, who.email ?? null, who.user ?? null, days]
    )

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    overview = (await import('@/lib/finance/receivables')).getReceivablesOverview
  })
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
    await c.query(`DELETE FROM site_settings WHERE key = 'store_time_zone'`)
    tx.client = c
  })
  afterEach(async () => {
    tx.client = null
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('lists every open invoice oldest first, whatever the period, and the figures beside it are that list', async () => {
    const before = await overview({ from: '2001-01-01', to: '2001-01-31' })
    await invoice('fresh', 5, 1000.5)
    await invoice('partly', 45, 250.25, 'partial')
    await invoice('old', 90, 99.99)
    // Not owed: paid, cancelled, a draft, returned.
    await invoice('paid', 31, 10, 'paid')
    await invoice('cancelled', 200, 10, 'unpaid', 'cancelled')
    await invoice('draft', 3, 10, 'unpaid', 'draft')
    await invoice('returned', 3, 10, 'unpaid', 'returned')

    // A period long ago, and the last 30 days: the same list.
    for (const period of [{ from: '2001-01-01', to: '2001-01-31' }, { from: '2026-01-01', to: '2099-12-31' }]) {
      const d = await overview(period)
      expect(mine(d.open_invoices).map(r => [r.order_number.split('-').pop(), r.days_outstanding, r.overdue, r.aging_bucket, r.total_amount])).toEqual([
        ['old', 90, true, 'd60_plus', 99.99],
        ['partly', 45, true, 'd31_60', 250.25],
        ['fresh', 5, false, 'd0_30', 1000.5],
      ])
      // Oldest first, every open one.
      const days = d.open_invoices.map(r => r.days_outstanding)
      expect(days).toEqual([...days].sort((a, b) => b - a))
      expect(d.open_invoices).toHaveLength(before.open_invoices.length + 3)
      // Outstanding and its count are the list, to the cent; so are the aging and the 60+ figure.
      expect(cents(d.current.outstanding)).toBe(cents(d.open_invoices.reduce((s, r) => s + r.total_amount, 0)))
      expect(cents(d.current.outstanding - before.current.outstanding)).toBe(135074)
      expect(d.current.invoice_count).toBe(d.open_invoices.length)
      expect(cents(d.by_aging.reduce((s, a) => s + a.amount, 0))).toBe(cents(d.current.outstanding))
      expect(cents(d.current.overdue)).toBe(cents(d.open_invoices.filter(r => r.days_outstanding > 60).reduce((s, r) => s + r.total_amount, 0)))
      expect('previous' in d).toBe(false)
    }
    // The chart keeps to the period: nothing was invoiced in January 2001.
    const old = await overview({ from: '2001-01-01', to: '2001-01-31' })
    expect(old.series.every(p => p.d0_30 === 0 && p.d31_60 === 0 && p.d60_plus === 0)).toBe(true)
  })

  it('keeps an unpaid order whose cancellation was refused, on the page and in the older list', async () => {
    const { getReceivablesAging } = await import('@/lib/payments/financial')
    const older = async () => (await getReceivablesAging({ pageSize: 100000 })).rows
    const before = await overview({ from: '2001-01-01', to: '2001-01-31' })
    await invoice('refused', 45, 250.25, 'unpaid', 'cancel_rejected')
    await invoice('asked', 5, 99.75, 'unpaid', 'cancel_requested')
    await invoice('cancelled', 5, 10, 'unpaid', 'cancelled')
    const d = await overview({ from: '2001-01-01', to: '2001-01-31' })
    const named = (rows: { order_number: string }[]) => mine(rows).map(r => r.order_number.split('-').pop())
    expect(named(d.open_invoices)).toEqual(['refused', 'asked'])
    expect(cents(d.current.outstanding - before.current.outstanding)).toBe(35000)
    expect(named(await older())).toEqual(['refused', 'asked'])
  })

  it('names who owes what today among the debtors, whatever the period', async () => {
    await invoice('a', 2, 40.4)
    await invoice('b', 70, 59.6)
    const d = await overview({ from: '2001-01-01', to: '2001-01-31' })
    const named = d.top_debtors.filter(r => r.customer_name.startsWith('Kunde '))
    expect(cents(named.reduce((s, r) => s + r.outstanding, 0))).toBe(10000)
    expect(Math.max(...named.map(r => r.oldest_days))).toBe(70)
  })

  it('gives each customer one line: the account, else the GSTIN, the phone however written, the mail address, the name', async () => {
    const ACCOUNT = '00000000-0000-4000-a000-0000000000c1'
    // One buyer twice, the phone written two ways; the newer invoice names her.
    await billed('d1', 40, 944, { name: 'D. Sample', phone: '9000000061' })
    await billed('d2', 10, 1000.5, { name: 'Devi Sample', phone: '+91 90000 00061' })
    // A company by its GSTIN, whatever phone each invoice carries; the phone shown is the newest there is.
    await billed('t1', 60, 127500, { name: 'Test Buyer Trading', gstin: '33AAACT1234B1Z5', phone: '8000000071' })
    await billed('t2', 30, 500.25, { name: 'Test Buyer Trading', gstin: '33 aaact1234b1z5', phone: '8000000072' })
    await billed('t3', 5, 99.75, { name: 'Test Buyer Trading Co', gstin: '33AAACT1234B1Z5' })
    // An account with that same phone stays apart from the invoices typed without one.
    await billed('a1', 15, 300, { name: 'API Customer', phone: '9000000061', user: ACCOUNT })
    // Known by name only, written two ways; by mail address; a placeholder phone is no phone.
    await billed('k1', 20, 75.75, { name: '  Kumar Stores ' })
    await billed('k2', 3, 24.25, { name: 'kumar stores' })
    await billed('e1', 25, 10.1, { name: 'Asha', email: 'Asha@Example.com' })
    await billed('e2', 2, 9.9, { name: 'Asha R', email: ' asha@example.com ' })
    await billed('z1', 1, 1, { name: 'Walk-in A', phone: '0000000000' })
    await billed('z2', 1, 2, { name: 'Walk-in B', phone: '0000000000' })

    const d = await overview({ from: '2001-01-01', to: '2001-01-31' })
    expect(d.top_debtors.map(r => [r.customer_name, r.customer_phone, r.invoice_count, cents(r.outstanding), r.oldest_days, r.user_id])).toEqual([
      ['Test Buyer Trading Co', '8000000072', 3, 12810000, 60, null],
      ['Devi Sample', '+91 90000 00061', 2, 194450, 40, null],
      ['API Customer', '9000000061', 1, 30000, 15, ACCOUNT],
      ['kumar stores', null, 2, 10000, 20, null],
      ['Asha R', null, 2, 2000, 25, null],
      ['Walk-in B', '0000000000', 1, 200, 1, null],
      ['Walk-in A', '0000000000', 1, 100, 1, null],
    ])
    // A line without an account opens its newest invoice.
    const { rows } = await c.query(`SELECT id::text FROM orders WHERE order_number = $1`, [`RCV-${tag}-t3`])
    expect(d.top_debtors[0].order_id).toBe(rows[0].id)
    // The figure above stays what is owed, and the lines add up to it.
    expect(cents(d.current.outstanding)).toBe(cents(d.top_debtors.reduce((s, r) => s + r.outstanding, 0)))
    expect(d.current.invoice_count).toBe(12)
  })
})
