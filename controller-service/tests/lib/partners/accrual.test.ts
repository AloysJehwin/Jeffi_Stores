import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn() }) }))

import { accruePartnerCommission } from '@controller/lib/partners/accrual'

const PARTNER = { owner_id: 'merchant', partner_id: 'p1', status: 'active', commission_pct: '10.00', commission_months: 12 }

function pool(o: { merchants?: any[]; charge?: any; first?: string | null } = {}) {
  const inserts: any[][] = []
  const query = vi.fn(async (sql: string, params: any[] = []) => {
    if (sql.includes('FROM owner_tenants ot') && sql.includes('JOIN partners p')) return { rows: o.merchants ?? [PARTNER] }
    if (sql.includes('FROM billing_charges WHERE id')) return { rows: o.charge === undefined ? [{ refunded_paise: 0, charged_at: '2026-03-01T00:00:00Z' }] : o.charge ? [o.charge] : [] }
    if (sql.includes('min(c.charged_at)')) return { rows: [{ at: o.first === undefined ? '2026-01-01T00:00:00Z' : o.first }] }
    if (sql.startsWith('INSERT INTO partner_commissions')) {
      inserts.push(params)
      return { rows: [], rowCount: 1 }
    }
    return { rows: [] }
  })
  return { pool: { query }, inserts, query }
}

describe('accruePartnerCommission', () => {
  it('books one commission for a charge of a partner merchant inside the window', async () => {
    const w = pool()
    expect(await accruePartnerCommission('t1', 'c1', 49900, w.pool)).toBe(1)
    expect(w.inserts).toEqual([['p1', 'c1', 'merchant', 't1', 49900, 4990]])
    expect(w.query.mock.calls.find(c => String(c[0]).startsWith('INSERT'))![0]).toContain('ON CONFLICT (charge_id) DO NOTHING')
  })

  it('converts a refund already on a charge abroad at its rate before taking it off', async () => {
    // A $46.98 charge at ₹84 is 394632 paise; a $4.99 refund is ₹419.16 of it, leaving 352716 to earn 10% on.
    const w = pool({ charge: { refunded_paise: 499, currency: 'USD', inr_rate: '84.000000', charged_at: '2026-03-01T00:00:00Z' } })
    expect(await accruePartnerCommission('t1', 'c1', 394632, w.pool)).toBe(1)
    expect(w.inserts).toEqual([['p1', 'c1', 'merchant', 't1', 352716, 35271]])
  })

  it('books nothing when the merchant has no active partner, no first payment, or the window has passed', async () => {
    expect(await accruePartnerCommission('t1', 'c1', 49900, pool({ merchants: [] }).pool)).toBe(0)
    expect(await accruePartnerCommission('t1', 'c1', 49900, pool({ first: null }).pool)).toBe(0)
    const late = pool({ charge: { refunded_paise: 0, charged_at: '2027-02-01T00:00:00Z' } })
    expect(await accruePartnerCommission('t1', 'c1', 49900, late.pool)).toBe(0)
    expect(late.inserts).toEqual([])
    expect(await accruePartnerCommission('t1', 'c1', 49900, pool({ charge: null }).pool)).toBe(0)
  })
})
