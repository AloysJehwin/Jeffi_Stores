// @vitest-environment node
//
// DB-backed (jeffi_test): what went back on an order (lib/finance/money-back.ts), read from its payments' own entries.
// Each case runs in a transaction that is rolled back.
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest'
import type { PoolClient } from 'pg'
import { API_DB_ENABLED, requireTestDb, uniqueSuffix } from '../db/harness'
import { endPool } from '../db/helpers'

describe.skipIf(!API_DB_ENABLED)('what went back on an order (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let moneyBack: typeof import('@/lib/finance/money-back').moneyBack
  let c: PoolClient
  const tag = uniqueSuffix()
  const at = '2026-12-01T10:00:00Z'
  let n = 0

  type Pay = { gateway?: string; amount?: number; status?: string; gw?: object }
  /** What went back on an order of 1,000 paid with `payments` (Razorpay, 1,000, refunded by default): [amount, purpose]. */
  const back = async (...payments: Pay[]) => {
    const { id } = (
      await c.query<{ id: string }>(
        `INSERT INTO orders (order_number, status, payment_status, source, subtotal, total_amount)
         VALUES ($1, 'cancelled', 'refunded', 'online', 1000, 1000) RETURNING id`,
        [`MB-${tag}-${++n}`]
      )
    ).rows[0]
    for (const [i, p] of payments.entries())
      await c.query(
        `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, gateway_response)
         VALUES ($1, 'card', $2, $3, $4, $5, $6)`,
        [id, p.gateway ?? 'razorpay', `pay_${tag}_${n}_${i}`, p.amount ?? 1000, p.status ?? 'refunded', JSON.stringify(p.gw ?? {})]
      )
    const rows = (await c.query<{ amount: string; purpose: string }>(`SELECT amount::text, purpose FROM (${moneyBack('$1::uuid')}) mb ORDER BY amount, purpose`, [id])).rows
    return rows.map(r => [Number(r.amount), r.purpose])
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    moneyBack = (await import('@/lib/finance/money-back')).moneyBack
  })
  beforeEach(async () => {
    c = await db.getClient()
    await c.query('BEGIN')
  })
  afterEach(async () => {
    await c.query('ROLLBACK')
    c.release()
  })
  afterAll(endPool)

  it('gives back the rest the Razorpay dashboard refunded before the webhook booked it: 200 for a change + 800', async () => {
    expect(await back({ gw: { partial_refunds: [{ id: 'rfnd_a', amount: 200, purpose: 'order_adjustment', at }] } })).toEqual([
      [200, 'order_adjustment'],
      [800, 'refund'],
    ])
  })

  it('counts nothing twice once the webhook books the refund that completes the payment', async () => {
    const gw = { partial_refunds: [{ id: 'rfnd_a', amount: 200, purpose: 'order_adjustment', at }, { id: 'rfnd_b', amount: 800, purpose: 'razorpay_dashboard', at }] }
    expect(await back({ gw })).toEqual([
      [200, 'order_adjustment'],
      [800, 'razorpay_dashboard'],
    ])
  })

  it('keeps 900 of 1,000 refunded another way at 900, and a top-up it closed at nothing', async () => {
    const gw = { partial_refunds: [{ id: 'ext_1a2b3c4d', amount: 900, purpose: 'refund', at }] }
    expect(await back({ gw })).toEqual([[900, 'refund']])
    expect(await back({ gw }, { amount: 180 })).toEqual([[900, 'refund']])
  })

  it('keeps a Stripe refund less a return charge at what went back', async () => {
    expect(await back({ gateway: 'stripe', gw: { partial_refunds: [{ id: 're_1', amount: 900, purpose: 'refund', at }] } })).toEqual([[900, 'refund']])
  })

  it('counts a payment refunded without any entry as its amount', async () => {
    expect(await back({})).toEqual([[1000, 'refund']])
  })
})
