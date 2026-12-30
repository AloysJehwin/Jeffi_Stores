import { describe, it, expect, vi, beforeEach } from 'vitest'
import { buildWhere, normalizeQuery } from '@jeffi/list-filters'

const tc = vi.hoisted(() => ({ billingTenantId: vi.fn(), resolveTenantId: vi.fn() }))
vi.mock('@/lib/tenancy/tenant-context', () => tc)

import { WALLET_ENTITY } from '@/lib/filters/entities/wallet'

const FLAGSHIP = '00000000-0000-0000-0000-000000000000'
const q = normalizeQuery(WALLET_ENTITY, new URLSearchParams())

beforeEach(() => {
  tc.billingTenantId.mockReset()
})

describe('wallet entity context', () => {
  it('binds the flagship tenant on a platform host (where resolveTenantId is null)', async () => {
    tc.resolveTenantId.mockResolvedValue(null)
    tc.billingTenantId.mockResolvedValue(FLAGSHIP)
    const ctx = await WALLET_ENTITY.context!(q)
    const w = buildWhere(WALLET_ENTITY, q, 1, { ctx })
    expect(w.where).not.toContain('FALSE')
    expect(w.params).toContain(FLAGSHIP)
  })

  it('lets an unresolvable store host surface instead of widening or emptying the list', async () => {
    tc.billingTenantId.mockRejectedValue(new Error('tenant unavailable'))
    await expect(WALLET_ENTITY.context!(q)).rejects.toThrow('tenant unavailable')
  })
})
