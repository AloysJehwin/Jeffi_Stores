import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), previewSheet: vi.fn(), applySheet: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/gtin-sync/sheet', async () => ({ ...(await vi.importActual<any>('@/lib/gtin-sync/sheet')), previewSheet: m.previewSheet, applySheet: m.applySheet }))

import { POST } from '@admin/app/api/(admin)/admin/products/barcodes/import/route'

const post = (body: unknown) => POST(new NextRequest('https://acme.jeffistores.in/api/admin/products/barcodes/import', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }))

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'o@x.test', role: 'staff', scopes: ['products:write'] })
  m.planGate.mockResolvedValue({ allowed: true })
})

describe('products barcodes import route', () => {
  it('previews the matches without writing', async () => {
    m.previewSheet.mockResolvedValue({ total: 1, matched: [] })
    const res = await post({ action: 'preview', rows: [{ part: 'A-1', ean: '4006381333931' }] })
    expect(await res.json()).toEqual({ preview: { total: 1, matched: [] } })
    expect(m.applySheet).not.toHaveBeenCalled()
  })
  it('applies the rows', async () => {
    m.applySheet.mockResolvedValue({ applied: 1, skipped: 0 })
    expect((await post({ action: 'apply', rows: [{ sku: 'X-1', ean: '4006381333931' }] })).status).toBe(200)
    expect(m.applySheet).toHaveBeenCalledWith([{ part: null, sku: 'X-1', ean: '4006381333931' }], 'o@x.test')
  })
  it('needs products:write and a valid action', async () => {
    expect((await post({ action: 'nope', rows: [] })).status).toBe(400)
    expect((await post({ action: 'preview', rows: 'x' })).status).toBe(400)
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ action: 'preview', rows: [] })).status).toBe(403)
  })
})
