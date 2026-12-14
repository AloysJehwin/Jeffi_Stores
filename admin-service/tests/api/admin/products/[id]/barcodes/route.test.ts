import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), planGate: vi.fn(), productBarcodes: vi.fn(), findOnAmazon: vi.fn(), decideCandidate: vi.fn(), amazonConfigured: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: m.planGate }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/amazon/client', () => ({ amazonConfigured: m.amazonConfigured }))
vi.mock('@/lib/gtin-sync/product', () => ({ productBarcodes: m.productBarcodes, findOnAmazon: m.findOnAmazon }))
vi.mock('@/lib/gtin-sync/candidates', () => ({ decideCandidate: m.decideCandidate }))

import { GET, POST, PATCH } from '@admin/app/api/(admin)/admin/products/[id]/barcodes/route'
import { BarcodeError } from '@/lib/gtin-sync/types'

const ID = '11111111-1111-4111-8111-111111111111'
const CAND = '22222222-2222-4222-8222-222222222222'
const ctx = { params: Promise.resolve({ id: ID }) }
const req = (method: string, body?: unknown) =>
  new NextRequest(`https://acme.jeffistores.in/api/admin/products/${ID}/barcodes`, { method, body: body ? JSON.stringify(body) : undefined, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'o@x.test', role: 'staff', scopes: ['products:read', 'products:write'] })
  m.planGate.mockResolvedValue({ allowed: true })
  m.amazonConfigured.mockResolvedValue(true)
})

describe('product barcodes route', () => {
  it('GET returns the units, candidates and strays', async () => {
    m.productBarcodes.mockResolvedValue({ units: [], strays: [] })
    expect(await (await GET(req('GET'), ctx)).json()).toEqual({ units: [], strays: [] })
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'products:read')
  })
  it('POST finds on Amazon and needs products:write and a connection', async () => {
    m.findOnAmazon.mockResolvedValue({ inline: true, counts: { safe: 1, review: 0, notFound: 0, errors: 0 } })
    expect((await POST(req('POST'), ctx)).status).toBe(200)
    expect(m.findOnAmazon).toHaveBeenCalledWith(ID, 'o@x.test')
    m.amazonConfigured.mockResolvedValue(false)
    expect((await POST(req('POST'), ctx)).status).toBe(409)
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await POST(req('POST'), ctx)).status).toBe(403)
  })
  it('PATCH confirms or rejects a candidate; the unit already having a barcode is a 409', async () => {
    m.decideCandidate.mockResolvedValue({ saved: true })
    expect((await PATCH(req('PATCH', { candidateId: CAND, action: 'confirm' }), ctx)).status).toBe(200)
    expect(m.decideCandidate).toHaveBeenCalledWith(CAND, 'confirm', 'o@x.test')
    m.decideCandidate.mockRejectedValue(new BarcodeError('That unit already has a barcode.', 409))
    expect((await PATCH(req('PATCH', { candidateId: CAND, action: 'confirm' }), ctx)).status).toBe(409)
    expect((await PATCH(req('PATCH', { candidateId: 'x', action: 'confirm' }), ctx)).status).toBe(400)
  })
})
