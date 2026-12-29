// @vitest-environment node
// A store outside India gets no India-only scope from its plan, and is never told to upgrade for one.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockQuery } = vi.hoisted(() => ({ mockQuery: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: mockQuery }) }))

import { getTenantPlan, invalidatePlanCache, planGate } from '@/lib/auth/plan-gate'

const SOLD = ['orders:read', 'gst:read', 'amazon:read', 'google_ads:read', 'delhivery:read']
const MIN_PLAN = [
  { slug: 'basic', tier: 1, scope_key: 'orders:read' },
  { slug: 'growth', tier: 2, scope_key: 'gst:read' },
  { slug: 'pro', tier: 3, scope_key: 'returns:read' },
]

function tenant(country: string | null) {
  mockQuery.mockImplementation(async (sql: string) =>
    sql.includes('FROM tenants t') ? { rows: [{ plan: 'growth', country, scopes: SOLD }] } : { rows: MIN_PLAN }
  )
}

beforeEach(() => {
  mockQuery.mockReset()
  invalidatePlanCache('t-in')
  invalidatePlanCache('t-de')
})

describe('plan gate by country', () => {
  it('keeps every scope the plan sells in India, or with no country', async () => {
    for (const country of ['IN', null]) {
      tenant(country)
      invalidatePlanCache('t-in')
      const { scopes, regionMasked } = await getTenantPlan('t-in')
      expect([...scopes].sort()).toEqual([...SOLD].sort())
      expect(regionMasked?.size).toBe(0)
      expect(await planGate('t-in', 'gst:read')).toEqual({ allowed: true, plan: 'growth', upgradeRequired: null })
    }
  })

  it('drops India-only and not-yet-international scopes outside India, keeping the wallet', async () => {
    tenant('DE')
    const { scopes, regionMasked } = await getTenantPlan('t-de')
    expect([...scopes].sort()).toEqual(['delhivery:read', 'orders:read'])
    expect(regionMasked?.has('gst:read')).toBe(true)
    expect(regionMasked?.has('merchant_sync:read')).toBe(true)
  })

  it('names no upgrade for a masked scope, but still does for an unsold one', async () => {
    tenant('DE')
    expect(await planGate('t-de', 'gst:read')).toEqual({ allowed: false, plan: 'growth', upgradeRequired: null })
    expect(await planGate('t-de', 'returns:read')).toEqual({ allowed: false, plan: 'growth', upgradeRequired: 'pro' })
  })
})
