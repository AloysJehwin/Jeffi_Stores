import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), settlementsPullPost: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/marketplace/flipkart-reports', () => ({ settlementsPullPost: m.settlementsPullPost }))

import * as route from '@admin/app/api/(admin)/admin/flipkart/settlements/pull/route'

const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['flipkart:read', 'flipkart:write'] }
const run = () => route.POST(new NextRequest('https://acme.jeffistores.in/api/admin/flipkart/settlements/pull', { method: 'POST' }))
const deny = (status: number) => NextResponse.json({ error: 'nope' }, { status })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.settlementsPullPost.mockResolvedValue(NextResponse.json({ ok: true, status: 'requested' }))
})

describe('flipkart settlements/pull route', () => {
  it('needs the flipkart:write scope and calls nothing without it', async () => {
    m.requireAdminScope.mockResolvedValue(deny(403))
    expect((await run()).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'flipkart:write')
    expect(m.settlementsPullPost).not.toHaveBeenCalled()
  })

  it('refuses a plan without Flipkart and calls nothing', async () => {
    m.planGate.mockResolvedValue({ allowed: false, plan: 'growth', upgradeRequired: 'pro' })
    const res = await run()
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'Flipkart needs the Pro plan.', upgradeRequired: 'pro' })
    expect(m.settlementsPullPost).not.toHaveBeenCalled()
  })

  it('hands the admin to settlementsPullPost and returns its answer', async () => {
    const res = await run()
    expect(await res.json()).toEqual({ ok: true, status: 'requested' })
    expect(m.settlementsPullPost).toHaveBeenCalledWith(ADMIN)
  })
})
