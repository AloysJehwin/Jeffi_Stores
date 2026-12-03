import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), ajioStockFile: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/marketplace/ajio-stock-route', () => ({ ajioStockFile: m.ajioStockFile }))

import * as route from '@admin/app/api/(admin)/admin/ajio/stock/file/route'

const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['ajio:read', 'ajio:write'] }
const req = () => new NextRequest('https://acme.jeffistores.in/api/admin/ajio/stock/file', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.ajioStockFile.mockResolvedValue(NextResponse.json({ ok: true }))
})

describe('ajio stock file route', () => {
  it('needs the ajio:write scope', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await route.POST(req())).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ajio:write')
    expect(m.ajioStockFile).not.toHaveBeenCalled()
  })
  it('refuses a plan without AJIO', async () => {
    m.planGate.mockResolvedValue({ allowed: false, plan: 'growth', upgradeRequired: 'pro' })
    expect((await route.POST(req())).status).toBe(403)
    expect(m.ajioStockFile).not.toHaveBeenCalled()
  })
  it('hands the upload to the file filler', async () => {
    const r = req()
    expect(await (await route.POST(r)).json()).toEqual({ ok: true })
    expect(m.ajioStockFile).toHaveBeenCalledWith(r)
  })
})
