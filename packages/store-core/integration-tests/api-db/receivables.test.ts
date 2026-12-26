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
  const mine = (rows: { order_number: string }[]) => rows.filter(r => r.order_number.startsWith(`RCV-${tag}-`))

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

  it('names who owes what today among the debtors, whatever the period', async () => {
    await invoice('a', 2, 40.4)
    await invoice('b', 70, 59.6)
    const d = await overview({ from: '2001-01-01', to: '2001-01-31' })
    const named = d.top_debtors.filter(r => r.customer_name.startsWith('Kunde '))
    expect(cents(named.reduce((s, r) => s + r.outstanding, 0))).toBe(10000)
    expect(Math.max(...named.map(r => r.oldest_days))).toBe(70)
  })
})
