import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), decidePrefix: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/gtin-sync/prefixes', () => ({ decidePrefix: m.decidePrefix }))

import { PUT } from '@admin/app/api/(admin)/admin/products/barcodes/prefixes/route'

const BRAND = '11111111-1111-4111-8111-111111111111'
const put = (body: unknown) => PUT(new NextRequest('https://acme.jeffistores.in/api/admin/products/barcodes/prefixes', { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'o@x.test', role: 'staff', scopes: ['products:write'] })
  m.planGate.mockResolvedValue({ allowed: true })
})

describe('products barcodes prefixes route', () => {
  it('records the decision', async () => {
    expect((await put({ brandId: BRAND, prefix: '0840203', status: 'trusted' })).status).toBe(200)
    expect(m.decidePrefix).toHaveBeenCalledWith(BRAND, '0840203', 'trusted', 'o@x.test')
  })
  it('needs products:write', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await put({ brandId: BRAND, prefix: '0840203', status: 'trusted' })).status).toBe(403)
    expect(m.decidePrefix).not.toHaveBeenCalled()
  })
  it('rejects a bad prefix or status', async () => {
    expect((await put({ brandId: BRAND, prefix: '08', status: 'trusted' })).status).toBe(400)
    expect((await put({ brandId: BRAND, prefix: '0840203', status: 'maybe' })).status).toBe(400)
  })
})
