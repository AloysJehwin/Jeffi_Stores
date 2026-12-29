import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ fixed: null as null | { id: string; currency: string; rate: number; factor: number }, sql: [] as { sql: string; params: unknown[] }[] }))
const m = vi.hoisted(() => ({ rate: vi.fn() }))
const query = async (sql: string, params: unknown[] = []) => {
  db.sql.push({ sql, params })
  if (sql.startsWith('SELECT')) return { rows: db.fixed ? [db.fixed] : [] }
  return { rows: [], rowCount: 0 }
}
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query }) }))
vi.mock('@/lib/payments/wallet', () => ({ setWalletRate: m.rate }))

import { holdPriceVersion } from '@/lib/billing/price-version'

// Made-up ids and a made-up US version: 0.012 dollars a rupee, factor 1.1.
const NOTED = '0b9d8c52-3f0e-4f43-9a51-2a9d3c1e7f10'
const OLDER = '5f2c1a77-8e3b-4c1d-b0a2-6d4e9f8a1c33'
const T = '7c0e2b14-1d5a-4e9b-8f3c-2b6a1d0e9f47'

beforeEach(() => {
  db.sql = []
  db.fixed = { id: NOTED, currency: 'USD', rate: 0.012, factor: 1.1 }
  m.rate.mockReset().mockResolvedValue({ ok: true, moved: 0 })
})

describe('holdPriceVersion', () => {
  it("fixes the noted confirmed version unless one is fixed, and shows the wallet at the fixed one's rate", async () => {
    expect(await holdPriceVersion(T, NOTED)).toBe(NOTED)
    expect(db.sql[0].sql).toContain('ON CONFLICT (tenant_id) DO NOTHING')
    expect(db.sql[0].sql).toContain('confirmed_at IS NOT NULL')
    expect(db.sql[0].params).toEqual([T, NOTED])
    expect(m.rate).toHaveBeenCalledWith(T, { currency: 'USD', perInr: 0.012 * 1.1, setId: NOTED }, { first: true })
  })

  it('keeps a version fixed by an earlier payment: the wallet follows that one', async () => {
    db.fixed = { id: OLDER, currency: 'USD', rate: 0.0125, factor: 1.1 }
    expect(await holdPriceVersion(T, NOTED)).toBe(OLDER)
    expect(m.rate).toHaveBeenCalledWith(T, expect.objectContaining({ setId: OLDER }), { first: true })
  })

  it('does nothing for a note that is no version id, or when nothing could be fixed', async () => {
    expect(await holdPriceVersion(T, 'not-a-version')).toBeNull()
    expect(db.sql).toHaveLength(0)
    db.fixed = null
    expect(await holdPriceVersion(T, NOTED)).toBeNull()
    expect(m.rate).not.toHaveBeenCalled()
  })

  it('throws when the wallet cannot be shown in that currency', async () => {
    m.rate.mockResolvedValue({ ok: false, error: 'wallet: an amount in USD where EUR is due; refused, not converted' })
    await expect(holdPriceVersion(T, NOTED)).rejects.toThrow('where EUR is due')
  })
})
