import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const query = vi.fn()
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ isPlatformAdmin: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query }) }))

import { GET } from '@controller/app/api/(admin)/admin/ecom/billing/overview/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { isPlatformAdmin } from '@/lib/auth/scopes'

const req = (qs = '') => new NextRequest(`http://localhost/api/admin/ecom/billing/overview${qs}`)
const soon = new Date(Date.now() - 27 * 86_400_000).toISOString()

function rows(sql: string) {
  if (sql.includes('AS new_mrr_prev'))
    return [
      {
        mrr: '12998',
        paying: 2,
        yearly: 0,
        // Not on a workspace billing subscription yet: their MRR still comes from the tenant row.
        legacy_mrr: '12998',
        legacy_paying: 2,
        legacy_yearly: 0,
        new_mrr: '4999',
        new_mrr_prev: '0',
        churned_mrr: '2999',
        churned_mrr_prev: '2999',
        churned: 1,
        churned_prev: 1,
      },
    ]
  if (sql.includes('AS amount_prev')) return [{ n: 2, amount: '12998', n_prev: 1, amount_prev: '7999' }]
  if (sql.includes('AS gateway_fees'))
    return [
      { cur: true, gmv: '1000', commission: '50', gateway_fees: '20', refunds: '0', orders: 3, failed: 1 },
      { cur: false, gmv: '500', commission: '25', gateway_fees: '10', refunds: '0', orders: 1, failed: 0 },
    ]
  if (sql.includes('FROM wallet_ledger') && sql.includes('GROUP BY 1, 2, 3'))
    return [
      { cur: true, category: 'recharge', entry_type: 'recharge', amount: '1000', n: 1 },
      { cur: true, category: 'whatsapp', entry_type: 'debit', amount: '-40', n: 4 },
    ]
  if (sql.includes('AS last_charge'))
    return [
      {
        id: 't1',
        name: 'Acme',
        plan: 'growth',
        billing_interval: 'monthly',
        mrr: '4999',
        amount: '4999',
        last_charge: soon,
      },
    ]
  if (sql.includes("'failed_payment'")) return [{ kind: 'failed_payment', id: 't2', name: 'Bravo' }]
  return []
}

describe('GET /api/admin/ecom/billing/overview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a', role: 'administrator', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(true)
    query.mockImplementation(async (sql: string) => ({ rows: rows(sql) }))
  })

  it('is gated on ecom_billing:read and platform admin', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    expect((await GET(req())).status).toBe(401)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ecom_billing:read')
    vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a', role: 'manager', scopes: [] } as any)
    vi.mocked(isPlatformAdmin).mockReturnValue(false)
    expect((await GET(req())).status).toBe(403)
    expect(query).not.toHaveBeenCalled()
  })

  it('lists sales in other currencies beside the rupee GMV, never in it', async () => {
    query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('count(DISTINCT tenant_id)::int AS stores')
        ? [
            { cur: true, currency: 'EUR', gross: '118', stores: 1 },
            { cur: false, currency: 'USD', gross: '40.5', stores: 2 },
          ]
        : rows(sql),
    }))
    const j = await (await GET(req('?from=2026-10-01&to=2026-10-10'))).json()
    expect(j.current.gmv).toBe(1000)
    expect(j.current.gmv_other).toEqual([{ currency: 'EUR', amount: 118, stores: 1 }])
    expect(j.previous.gmv_other).toEqual([{ currency: 'USD', amount: 40.5, stores: 2 }])
    const sums = query.mock.calls.map(c => String(c[0])).filter(s => s.includes('AS gateway_fees'))
    expect(sums.length).toBeGreaterThan(0)
    for (const s of sums) expect(s).toContain(`currency = 'INR'`)
  })

  it('counts a bill abroad in rupees at its stored rate, and shows it in its own currency', async () => {
    const due = new Date(Date.now() + 3 * 86_400_000).toISOString()
    query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('AS own_amount')
        ? [{ cur: true, currency: 'USD', own_amount: '46.98', stores: 1 }]
        : sql.includes('AS due_at')
          ? [{ id: 't3', name: 'Charlie', plan: 'growth', billing_interval: 'monthly', amount: '3946.32', currency: 'USD', own: '46.98', due_at: due, lines: [{ kind: 'store_plan', label: 'Store plan' }] }]
          : rows(sql),
    }))
    const j = await (await GET(req('?from=2026-10-01&to=2026-10-10'))).json()
    expect(j.current.collected_other).toEqual([{ currency: 'USD', amount: 46.98, stores: 1 }])
    expect(j.previous.collected_other).toEqual([])
    expect(j.renewals_7d.find((r: { id: string }) => r.id === 't3')).toMatchObject({ amount: 3946.32, currency: 'USD', own: 46.98 })
    expect(j.renewals_7d.find((r: { id: string }) => r.id === 't1')).toMatchObject({ currency: 'INR', own: null })
    const sqls = query.mock.calls.map(c => String(c[0]))
    // Collected and MRR: each charge and bill at the rate stored on it (rupees: 1).
    expect(sqls.some(s => s.includes('(ch.amount_paise - ch.refunded_paise)::numeric / 100 * ch.inr_rate'))).toBe(true)
    expect(sqls.some(s => s.includes('END / 100 * b.inr_rate'))).toBe(true)
  })

  it('returns MRR, movement, collections, wallet revenue and renewals', async () => {
    const j = await (await GET(req('?from=2026-10-01&to=2026-10-10'))).json()
    expect(j.snapshot).toMatchObject({ mrr: 12998, arr: 155976, paying: 2, arpa: 6499 })
    expect(j.current).toMatchObject({
      new_mrr: 4999,
      churned_mrr: 2999,
      net_new_mrr: 2000,
      collected: 12998,
      charges: 2,
      gmv: 1000,
      commission: 50,
      failed: 1,
    })
    expect(j.previous).toMatchObject({ net_new_mrr: -2999, gmv: 500 })
    expect(j.current.wallet).toMatchObject({ topups: 1000, topup_count: 1, messaging: 40 })
    expect(j.deltas.gmv).toBe(1)
    expect(j.renewals_7d).toHaveLength(1)
    expect(j.renewals_7d[0]).toMatchObject({ id: 't1', amount: 4999 })
    expect(j.attention[0]).toMatchObject({ key: 'failed_payment', severity: 'critical' })
  })
})
