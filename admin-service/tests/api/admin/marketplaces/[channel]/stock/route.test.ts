import '../../../../../../../infra/shared/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), india: true, stockGet: vi.fn(), stockPush: vi.fn(), stockSettingsPut: vi.fn() }))
vi.mock('@/lib/auth/jwt', async importOriginal => ({ ...(await importOriginal<object>()), requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', async importOriginal => ({ ...(await importOriginal<object>()), currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: async () => ({ isIndia: m.india }) }))
vi.mock('@/lib/marketplace/catalog-routes', async importOriginal => ({ ...(await importOriginal<object>()), stockGet: m.stockGet, stockPush: m.stockPush, stockSettingsPut: m.stockSettingsPut }))

import { GET, POST, PUT } from '@admin/app/api/(admin)/admin/marketplaces/[channel]/stock/route'

const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: [] as string[] }
const req = (channel: string, method = 'GET', qs = '') => new NextRequest(`https://acme.jeffistores.in/api/admin/marketplaces/${channel}/stock${qs}`, { method })
const route = (channel: string) => ({ params: Promise.resolve({ channel }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.india = true
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  for (const f of [m.stockGet, m.stockPush, m.stockSettingsPut]) f.mockResolvedValue(NextResponse.json({ ok: true }))
})

describe('shared stock route', () => {
  it("serves a channel of the description under its own scopes", async () => {
    expect((await GET(req('demo', 'GET', ''), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:read')
    expect(m.stockGet).toHaveBeenCalledWith('demo')
    expect((await POST(req('demo', 'POST', ''), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:write')
    expect(m.stockPush).toHaveBeenCalledWith('demo', ADMIN)
    expect((await PUT(req('demo', 'PUT', ''), route('demo'))).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenLastCalledWith(expect.any(NextRequest), 'demo:write')
    expect(m.stockSettingsPut).toHaveBeenCalledWith(expect.any(NextRequest), 'demo', ADMIN)
  })

  it("is a 404 for a channel with routes of its own, an unknown one, or one the store's country lacks", async () => {
    m.india = false
    for (const ch of ['demo_in', 'flipkart', 'amazon', 'nope']) expect((await GET(req(ch, 'GET', ''), route(ch))).status).toBe(404)
    expect((await GET(req('demo', 'GET', ''), route('demo'))).status).toBe(200)
    m.india = true
    expect((await GET(req('demo_in', 'GET', ''), route('demo_in'))).status).toBe(200)
    expect(m.stockGet).toHaveBeenCalledTimes(2)
  })

  it('stops at a missing scope or plan', async () => {
    m.requireAdminScope.mockResolvedValueOnce(NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 }))
    expect((await PUT(req('demo', 'PUT', ''), route('demo'))).status).toBe(403)
    m.planGate.mockResolvedValueOnce({ allowed: false, plan: 'basic', upgradeRequired: 'pro' })
    const locked = await PUT(req('demo', 'PUT', ''), route('demo'))
    expect(locked.status).toBe(403)
    expect((await locked.json()).upgradeRequired).toBe('pro')
    expect(m.stockSettingsPut).not.toHaveBeenCalled()
  })
})
