import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))

import { GET, PATCH, DELETE } from '@admin/app/api/(admin)/admin/suppliers/[id]/catalogue/[psId]/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'

const SUP = '22222222-2222-4222-8222-222222222222'
const PS = '66666666-6666-4666-8666-666666666666'
const PROD = '33333333-3333-4333-8333-333333333333'
const SUB = '55555555-5555-4555-8555-555555555555'
const params = (psId = PS) => ({ params: Promise.resolve({ id: SUP, psId }) })
const req = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/x', { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) })

const link = {
  id: PS, product_id: PROD, variant_id: null, sub_variant_id: SUB, supplier_id: SUP, unit_cost: '40', list_price: null, discount_pct: null, gst_inclusive: false,
  purchase_unit: 'box', purchase_unit_factor: '12', moq: '1', lead_time_days: 3, is_preferred: true, notes: null, supplier_sku: 'AC-1',
}
const client = { query: vi.fn() }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(queryOne).mockReset()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
  client.query.mockImplementation(async (sql: string) => (sql.includes('INSERT INTO') ? { rows: [{ id: 'ps-new' }] } : { rows: [] }))
  vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/admin/suppliers/[id]/catalogue/[psId]', () => {
  it('needs inventory:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await GET(req('GET'), params())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:read')
  })

  it('returns 404 for an unknown or malformed link', async () => {
    expect((await GET(req('GET'), params('nope'))).status).toBe(404)
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await GET(req('GET'), params())).status).toBe(404)
  })

  it('returns the price history and recent purchases of the leaf', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...link, is_active: false })
    vi.mocked(queryMany).mockResolvedValueOnce([{ id: PS, unit_cost: '40' }]).mockResolvedValueOnce([{ po_number: 'PO-9' }])
    const body = await (await GET(req('GET'), params())).json()
    expect(body).toEqual({ prices: [{ id: PS, unit_cost: '40' }], purchases: [{ po_number: 'PO-9' }] })
    expect(vi.mocked(queryMany).mock.calls[1][1]).toEqual([PROD, null, SUB, SUP])
    // A product added by hand has no price yet: that row is no history.
    expect(String(vi.mocked(queryMany).mock.calls[0][0])).toContain('unit_cost > 0')
  })
})

describe('PATCH /api/admin/suppliers/[id]/catalogue/[psId]', () => {
  it('needs inventory:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await PATCH(req('PATCH', {}), params())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:write')
  })

  it('rejects bad input and unknown links', async () => {
    expect((await PATCH(req('PATCH', 'nope{'), params())).status).toBe(400)
    const bad = await PATCH(req('PATCH', { purchase_unit_factor: 0 }), params())
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('supplierPriceFieldInvalid')
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await PATCH(req('PATCH', { moq: 2 }), params())).status).toBe(404)
  })

  it('starts a new dated row for a new price and keeps the old one as history', async () => {
    vi.mocked(queryOne).mockResolvedValue(link)
    const res = await PATCH(req('PATCH', { unit_cost: 42 }), params())
    expect(await res.json()).toEqual({ success: true, id: 'ps-new', newRow: true })
    const [deactivate, insert] = client.query.mock.calls
    expect(String(deactivate[0])).toContain('SET is_active = false')
    expect(String(insert[0])).toContain('FROM product_suppliers WHERE id = $1')
    expect((insert[1] as unknown[]).slice(0, 2)).toEqual([PS, 42])
  })

  it('works a new price out from a list price and its discount', async () => {
    vi.mocked(queryOne).mockResolvedValue(link)
    expect(await (await PATCH(req('PATCH', { list_price: '100', discount_pct: '40' }), params())).json()).toMatchObject({ newRow: true })
    const insert = client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO product_suppliers'))![1] as unknown[]
    expect(insert[1]).toBe(60)
    expect(insert.slice(-2)).toEqual([100, 40])
    expect((await PATCH(req('PATCH', { list_price: 100, discount_pct: 120 }), params())).status).toBe(400)
  })

  it('edits other fields in place', async () => {
    vi.mocked(queryOne).mockResolvedValue(link)
    const res = await PATCH(req('PATCH', { supplier_sku: 'AC-2', moq: '' }), params())
    expect(await res.json()).toEqual({ success: true, id: PS, newRow: false })
    expect(client.query).toHaveBeenCalledTimes(1)
    expect(client.query.mock.calls[0][1]).toEqual([PS, false, null, 3, true, null, 'box', '12', 'AC-2', null, null])
  })

  it('returns 500 when the transaction fails', async () => {
    vi.mocked(queryOne).mockResolvedValue(link)
    vi.mocked(withTransaction).mockRejectedValue(new Error('boom'))
    expect((await PATCH(req('PATCH', { unit_cost: 1 }), params())).status).toBe(500)
  })
})

describe('DELETE /api/admin/suppliers/[id]/catalogue/[psId]', () => {
  it('needs inventory:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await DELETE(req('DELETE'), params())).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:write')
  })

  it('returns 404 for an unknown link', async () => {
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await DELETE(req('DELETE'), params())).status).toBe(404)
  })

  it('takes the line off and clears the leaf supplier it was preferred for', async () => {
    vi.mocked(queryOne).mockResolvedValue(link)
    expect(await (await DELETE(req('DELETE'), params())).json()).toEqual({ success: true })
    const sqls = client.query.mock.calls.map(c => String(c[0]))
    expect(sqls[0]).toContain('SET is_active = false')
    // It stays off, also when an order writes the link again.
    expect(sqls[0]).toContain('removed_at = NOW()')
    expect(sqls[1]).toContain('UPDATE product_sub_variants SET supplier_id = NULL')
  })
})
