import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'

const { fetchPayment } = vi.hoisted(() => ({ fetchPayment: vi.fn() }))
vi.mock('@/lib/payments/razorpay', () => ({ getRazorpayInstance: () => ({ payments: { fetch: fetchPayment } }) }))

import { razorpayFetcher } from '@controller/lib/costs/razorpay'

const range = { from: '2026-11-01', to: '2026-11-30' }

function fakePool(charges: Record<string, unknown>[], topups: Record<string, unknown>[]) {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => ({ rows: /FROM billing_charges/.test(sql) ? charges : topups }))
  return { pool: { query } as unknown as Pool, query }
}

beforeEach(() => {
  fetchPayment.mockReset()
  process.env.RAZORPAY_KEY_ID = 'rzp_test'
  process.env.RAZORPAY_KEY_SECRET = 'secret'
})

describe('razorpayFetcher', () => {
  it('reports missing keys', () => {
    delete process.env.RAZORPAY_KEY_ID
    delete process.env.RAZORPAY_KEY_SECRET
    expect(razorpayFetcher.status()).toMatchObject({ configured: false, missing: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'] })
    process.env.RAZORPAY_KEY_ID = 'rzp_test'
    process.env.RAZORPAY_KEY_SECRET = 'secret'
    expect(razorpayFetcher.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('turns charges and top-ups into fee rows (paise to rupees, GST in the note)', async () => {
    const { pool, query } = fakePool([{ id: 'pay_c1', tenant_id: 't1', day: '2026-11-03' }], [{ id: 'pay_w1', tenant_id: 't2', day: '2026-11-04' }])
    fetchPayment.mockImplementation(async (id: string) => (id === 'pay_c1' ? { fee: 2360, tax: 360 } : { fee: 118, tax: 18 }))
    const rows = await razorpayFetcher.fetch(range, { pool })
    expect(rows).toEqual(expect.arrayContaining([
      { provider: 'razorpay', service: 'Subscription charge fee', category: 'fees', tenantId: 't1', day: '2026-11-03', amount: 23.6, currency: 'INR', ref: 'pay_c1', note: 'GST Rs 3.6' },
      { provider: 'razorpay', service: 'Wallet top-up fee', category: 'fees', tenantId: 't2', day: '2026-11-04', amount: 1.18, currency: 'INR', ref: 'pay_w1', note: 'GST Rs 0.18' },
    ]))
    expect(rows).toHaveLength(2)
    expect(query).toHaveBeenCalledTimes(2)
  })

  it('bounds both queries to the UTC days of the range', async () => {
    const { pool, query } = fakePool([], [])
    await razorpayFetcher.fetch(range, { pool })
    for (const [sql, params] of query.mock.calls) {
      expect(params).toEqual(['2026-11-01', '2026-11-30'])
      expect(sql).toMatch(/>= \(\$1::date\)/)
      expect(sql).toMatch(/< \(\(\$2::date\) \+ 1\)/)
      expect(sql).toMatch(/AT TIME ZONE 'UTC'/)
    }
    const topupSql = query.mock.calls.find(c => /wallet_ledger/.test(c[0]))![0]
    expect(topupSql).toMatch(/entry_type = 'recharge'/)
    expect(topupSql).toContain('pay\\_%')
    expect(fetchPayment).not.toHaveBeenCalled()
  })

  it('skips zero fees and payments Razorpay does not have', async () => {
    const { pool } = fakePool([
      { id: 'pay_free', tenant_id: 't1', day: '2026-11-01' },
      { id: 'pay_404', tenant_id: 't1', day: '2026-11-01' },
      { id: 'pay_bad', tenant_id: 't1', day: '2026-11-01' },
      { id: 'pay_ok', tenant_id: 't1', day: '2026-11-01' },
    ], [])
    fetchPayment.mockImplementation(async (id: string) => {
      if (id === 'pay_free') return { fee: 0, tax: 0 }
      if (id === 'pay_404') throw { statusCode: 404, error: { code: 'BAD_REQUEST_ERROR' } }
      if (id === 'pay_bad') throw { statusCode: 400, error: { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' } }
      return { fee: 100, tax: 15 }
    })
    const rows = await razorpayFetcher.fetch(range, { pool })
    expect(rows.map(r => r.ref)).toEqual(['pay_ok'])
  })

  it('rethrows any other Razorpay error', async () => {
    const { pool } = fakePool([{ id: 'pay_x', tenant_id: 't1', day: '2026-11-01' }], [])
    fetchPayment.mockRejectedValue({ statusCode: 500, error: { code: 'SERVER_ERROR', description: 'boom' } })
    await expect(razorpayFetcher.fetch(range, { pool })).rejects.toMatchObject({ statusCode: 500 })
  })

  it('runs at most four fetches at a time', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => ({ id: `pay_${i}`, tenant_id: 't', day: '2026-11-01' }))
    const { pool } = fakePool(ids, [])
    let inFlight = 0
    let peak = 0
    fetchPayment.mockImplementation(async () => {
      inFlight++
      peak = Math.max(peak, inFlight)
      await new Promise(r => setTimeout(r, 5))
      inFlight--
      return { fee: 100, tax: 0 }
    })
    const rows = await razorpayFetcher.fetch(range, { pool })
    expect(rows).toHaveLength(12)
    expect(peak).toBe(4)
  })
})
