import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'

const { fetchPayment } = vi.hoisted(() => ({ fetchPayment: vi.fn() }))
vi.mock('@/lib/payments/razorpay', () => ({ getCentralRazorpay: async () => ({ payments: { fetch: fetchPayment } }) }))

import { razorpayFetcher } from '@controller/lib/costs/razorpay'

const range = { from: '2026-11-01', to: '2026-11-30' }

function fakePool(charges: Record<string, unknown>[], topups: Record<string, unknown>[], designs: Record<string, unknown>[] = []) {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => ({ rows: /FROM billing_charges/.test(sql) ? charges : /site_studio_sessions/.test(sql) ? designs : topups }))
  return { pool: { query } as unknown as Pool, query }
}

beforeEach(() => {
  fetchPayment.mockReset()
})

describe('razorpayFetcher', () => {
  it('is always listed as set up: the central account may be saved in the controller', () => {
    expect(razorpayFetcher.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('turns charges, top-ups and site designs into fee rows (paise to rupees, GST in the note)', async () => {
    const { pool, query } = fakePool([{ id: 'pay_c1', tenant_id: 't1', day: '2026-11-03' }], [{ id: 'pay_w1', tenant_id: 't2', day: '2026-11-04' }], [{ id: 'pay_d1', tenant_id: null, day: '2026-11-05' }])
    fetchPayment.mockImplementation(async (id: string) => (id === 'pay_c1' ? { fee: 2360, tax: 360 } : id === 'pay_d1' ? { fee: 236, tax: 36 } : { fee: 118, tax: 18 }))
    const rows = await razorpayFetcher.fetch(range, { pool })
    expect(rows).toEqual(expect.arrayContaining([
      { provider: 'razorpay', service: 'Subscription charge fee', category: 'fees', tenantId: 't1', day: '2026-11-03', amount: 23.6, currency: 'INR', ref: 'pay_c1', note: 'GST Rs 3.6' },
      { provider: 'razorpay', service: 'Wallet top-up fee', category: 'fees', tenantId: 't2', day: '2026-11-04', amount: 1.18, currency: 'INR', ref: 'pay_w1', note: 'GST Rs 0.18' },
      { provider: 'razorpay', service: 'Site design fee', category: 'fees', tenantId: null, day: '2026-11-05', amount: 2.36, currency: 'INR', ref: 'pay_d1', note: 'GST Rs 0.36' },
    ]))
    expect(rows).toHaveLength(3)
    expect(query).toHaveBeenCalledTimes(3)
  })

  it('bounds every query to the UTC days of the range', async () => {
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
    const designSql = query.mock.calls.find(c => /site_studio_sessions/.test(c[0]))![0]
    expect(designSql).toContain(`p.e->>'payment' IS NOT NULL`)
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
