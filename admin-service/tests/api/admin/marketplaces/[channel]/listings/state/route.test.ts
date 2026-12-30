import '../../../../../../../../infra/shared/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), india: true, fn: vi.fn() }))
vi.mock('@/lib/auth/jwt', async importOriginal => ({ ...(await importOriginal<object>()), requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', async importOriginal => ({ ...(await importOriginal<object>()), currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: async () => ({ isIndia: m.india }) }))
vi.mock('@/lib/marketplace/files-route', async importOriginal => ({ ...(await importOriginal<object>()), listingStatesGet: m.fn }))

import { GET } from '@admin/app/api/(admin)/admin/marketplaces/[channel]/listings/state/route'

const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: [] as string[] }
const req = (channel: string) => new NextRequest(`https://acme.jeffistores.in/api/admin/marketplaces/${channel}/listings/state`, { method: 'GET' })
const route = (channel: string) => ({ params: Promise.resolve({ channel }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.india = true
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.fn.mockResolvedValue(NextResponse.json({ ok: true }))
})

describe('shared listing state route', () => {
  it('serves a channel of the description under its own scopes', async () => {
    expect((await GET(req('demo'), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:read')
    expect(m.fn).toHaveBeenCalledWith('demo')
  })

  it("is a 404 for a channel with routes of its own, an unknown one, or one the store's country lacks", async () => {
    m.india = false
    for (const ch of ['demo_in', 'flipkart', 'amazon', 'nope']) expect((await GET(req(ch), route(ch))).status).toBe(404)
    m.india = true
    expect((await GET(req('demo_in'), route('demo_in'))).status).toBe(200)
    expect(m.fn).toHaveBeenCalledTimes(1)
  })

  it('stops at a missing scope or plan', async () => {
    m.requireAdminScope.mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await GET(req('demo'), route('demo'))).status).toBe(403)
    m.planGate.mockResolvedValueOnce({ allowed: false, plan: 'basic', upgradeRequired: 'pro' })
    expect((await GET(req('demo'), route('demo'))).status).toBe(403)
    expect(m.fn).not.toHaveBeenCalled()
  })
})
