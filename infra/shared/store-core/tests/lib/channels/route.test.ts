import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ gate: vi.fn(), region: vi.fn() }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.gate }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.region }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn(), getClient: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/integrations/resolve', () => ({ IntegrationNotConnectedError: class IntegrationNotConnectedError extends Error {} }))

import { withPlan } from '@/lib/channels/route'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const ADMIN = { adminId: 'a1', email: 'a@x.in', role: 'admin', scopes: [] } as any
const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

const refusal = async (r: unknown) => {
  expect(r).toBeInstanceOf(NextResponse)
  const res = r as NextResponse
  return { status: res.status, body: await res.json() }
}

beforeEach(() => {
  vi.clearAllMocks()
  m.region.mockResolvedValue(INDIA_REGION)
})

describe('withPlan', () => {
  it('passes the admin through when the plan has the feature', async () => {
    m.gate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
    expect(await withPlan(ADMIN, 'ajio:write', 'AJIO')).toBe(ADMIN)
  })

  it('names the plan to upgrade to', async () => {
    m.gate.mockResolvedValue({ allowed: false, plan: 'basic', upgradeRequired: 'growth' })
    expect(await refusal(await withPlan(ADMIN, 'ajio:write', 'AJIO'))).toEqual({
      status: 403,
      body: { error: 'AJIO needs the Growth plan.', upgradeRequired: 'growth' },
    })
    expect(m.region).not.toHaveBeenCalled()
  })

  it('keeps the Pro plan wording for an Indian store with no plan to name', async () => {
    m.gate.mockResolvedValue({ allowed: false, plan: 'basic', upgradeRequired: null })
    expect((await refusal(await withPlan(ADMIN, 'ajio:write', 'AJIO'))).body).toEqual({ error: 'AJIO needs the Pro plan.', upgradeRequired: 'pro' })
  })

  it("says a store abroad can't have the feature in its country", async () => {
    m.gate.mockResolvedValue({ allowed: false, plan: 'pro', upgradeRequired: null })
    m.region.mockResolvedValue(DE)
    expect(await refusal(await withPlan(ADMIN, 'ajio:write', 'AJIO'))).toEqual({
      status: 403,
      body: { error: "AJIO isn't available in your store's country." },
    })
  })

  it('reads a region it cannot load as India', async () => {
    m.gate.mockResolvedValue({ allowed: false, plan: 'basic', upgradeRequired: null })
    m.region.mockRejectedValue(new Error('no tenant'))
    expect((await refusal(await withPlan(ADMIN, 'ajio:write', 'AJIO'))).body.error).toBe('AJIO needs the Pro plan.')
  })

  it('hands back a refusal from the scope check unchanged', async () => {
    const denied = NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    expect(await withPlan(denied, 'ajio:write', 'AJIO')).toBe(denied)
    expect(m.gate).not.toHaveBeenCalled()
  })
})
