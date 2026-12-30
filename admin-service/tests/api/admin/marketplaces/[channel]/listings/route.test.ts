import '../../../../../../../infra/shared/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), india: true, listingsGet: vi.fn(), listingsReport: vi.fn(), listingsSave: vi.fn() }))
vi.mock('@/lib/auth/jwt', async importOriginal => ({ ...(await importOriginal<object>()), requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', async importOriginal => ({ ...(await importOriginal<object>()), currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: async () => ({ isIndia: m.india }) }))
vi.mock('@/lib/marketplace/catalog-routes', async importOriginal => ({ ...(await importOriginal<object>()), listingsGet: m.listingsGet, listingsReport: m.listingsReport, listingsSave: m.listingsSave }))

import { GET, PUT, POST } from '@admin/app/api/(admin)/admin/marketplaces/[channel]/listings/route'

const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: [] as string[] }
const req = (channel: string, method = 'GET', qs = '') => new NextRequest(`https://acme.jeffistores.in/api/admin/marketplaces/${channel}/listings${qs}`, { method })
const route = (channel: string) => ({ params: Promise.resolve({ channel }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.india = true
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  for (const f of [m.listingsGet, m.listingsReport, m.listingsSave]) f.mockResolvedValue(NextResponse.json({ ok: true }))
})

describe('shared listings route', () => {
  it("serves a channel of the description under its own scopes", async () => {
    expect((await GET(req('demo', 'GET', ''), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:read')
    expect(m.listingsGet).toHaveBeenCalledWith('demo')
    expect((await PUT(req('demo', 'PUT', ''), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:write')
    expect(m.listingsSave).toHaveBeenCalledWith(expect.any(NextRequest), 'demo', ADMIN)
    expect((await POST(req('demo', 'POST', '?action=report'), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:write')
    expect(m.listingsReport).toHaveBeenCalledWith(expect.any(NextRequest), 'demo', ADMIN)
  })

  it("is a 404 for a channel with routes of its own, an unknown one, or one the store's country lacks", async () => {
    m.india = false
    for (const ch of ['demo_in', 'flipkart', 'amazon', 'nope']) expect((await GET(req(ch, 'GET', ''), route(ch))).status).toBe(404)
    expect((await GET(req('demo', 'GET', ''), route('demo'))).status).toBe(200)
    m.india = true
    expect((await GET(req('demo_in', 'GET', ''), route('demo_in'))).status).toBe(200)
    expect(m.listingsGet).toHaveBeenCalledTimes(2)
  })

  it('stops at a missing scope or plan', async () => {
    m.requireAdminScope.mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await POST(req('demo', 'POST', '?action=report'), route('demo'))).status).toBe(403)
    m.planGate.mockResolvedValueOnce({ allowed: false, plan: 'basic', upgradeRequired: 'pro' })
    const locked = await POST(req('demo', 'POST', '?action=report'), route('demo'))
    expect(locked.status).toBe(403)
    expect((await locked.json()).upgradeRequired).toBe('pro')
    expect(m.listingsReport).not.toHaveBeenCalled()
  })

  it('refuses a POST without the report action', async () => {
    expect((await POST(req('demo', 'POST'), route('demo'))).status).toBe(400)
    expect(m.listingsReport).not.toHaveBeenCalled()
  })
})
