import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), ajioReportsImport: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/marketplace/ajio-import-route', () => ({ ajioReportsImport: m.ajioReportsImport }))

import * as route from '@admin/app/api/(admin)/admin/ajio/reports/route'

const ADMIN = { adminId: 'a1', email: 'owner@crm.test', role: 'staff', scopes: ['ajio:read', 'ajio:write'] }
const req = () => new NextRequest('https://acme.jeffistores.in/api/admin/ajio/reports', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue(ADMIN)
  m.planGate.mockResolvedValue({ allowed: true, plan: 'pro', upgradeRequired: null })
  m.ajioReportsImport.mockResolvedValue(NextResponse.json({ ok: true }))
})

describe('ajio reports route', () => {
  it('needs the ajio:write scope and imports nothing without it', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await route.POST(req())).status).toBe(403)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'ajio:write')
    expect(m.ajioReportsImport).not.toHaveBeenCalled()
  })
  it('refuses a plan without AJIO', async () => {
    m.planGate.mockResolvedValue({ allowed: false, plan: 'growth', upgradeRequired: 'pro' })
    expect((await route.POST(req())).status).toBe(403)
    expect(m.ajioReportsImport).not.toHaveBeenCalled()
  })
  it('hands the upload to the import and returns its answer', async () => {
    const r = req()
    const res = await route.POST(r)
    expect(await res.json()).toEqual({ ok: true })
    expect(m.ajioReportsImport).toHaveBeenCalledWith(r, ADMIN)
  })
})
