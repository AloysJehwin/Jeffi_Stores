import { describe, it, expect, vi, beforeEach } from 'vitest'
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))
vi.mock('@/lib/i18n/content/staff', () => ({ STAFF_PRODUCT_LINE: [], localizeForStaff: vi.fn(async (rows: unknown[]) => rows) }))

import { GET, POST } from '@admin/app/api/(admin)/admin/suppliers/[id]/catalogue/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const SUP = '22222222-2222-4222-8222-222222222222'
const PROD = '33333333-3333-4333-8333-333333333333'
const VAR = '44444444-4444-4444-8444-444444444444'
const SUB = '55555555-5555-4555-8555-555555555555'
const params = (id = SUP) => ({ params: Promise.resolve({ id }) })
const get = (qs = '', id = SUP) => GET(new NextRequest(`http://localhost/x${qs}`), params(id))
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), params())

const row = {
  id: 'ps1', product_id: PROD, variant_id: null, sub_variant_id: null, line_variant_id: null, product_name: 'Drill, 18V',
  variant_name: null, sub_variant_name: null, sku: 'DR-1', supplier_sku: 'AC-9', unit_cost: '100', currency: 'INR',
  gst_inclusive: false, moq: '2', lead_time_days: 7, is_preferred: true, purchase_unit: 'box', purchase_unit_factor: '10',
  effective_date: '2026-12-01', notes: null, gst: '18', hsn_code: '8467', mrp: '150', sell_unit_label: 'pc',
  sell_unit_dimension: 'count', stock: '5', inbound: '0', sold: '30',
}

function fakeClient(live: unknown = null) {
  return {
    query: vi.fn(async (sql: string, _params?: unknown[]) => {
      if (sql.includes('INSERT INTO product_suppliers')) return { rows: [{ id: 'ps-new' }] }
      if (sql.includes('SELECT id, product_id')) return { rows: live ? [live] : [] }
      return { rows: [] }
    }),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(queryOne).mockReset()
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/admin/suppliers/[id]/catalogue', () => {
  it('needs inventory:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:read')
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown or malformed supplier', async () => {
    expect((await get('', 'nope')).status).toBe(404)
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })

  it('returns rows with a reorder suggestion in purchase units, searching with an escaped pattern', async () => {
    vi.mocked(queryOne).mockResolvedValue({ name: 'Acme' })
    vi.mocked(queryMany).mockResolvedValue([row])
    const body = await (await get('?q=50%25_off')).json()
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual([SUP, '%50\\%\\_off%', null])
    expect(body.days).toBe(30)
    // 30 sold in 30 days, 5 on hand: 39 base units to cover 44 days, 4 boxes of 10.
    expect(body.rows[0]).toMatchObject({ id: 'ps1', unit_cost: 100, moq: 2, supplier_sku: 'AC-9', suggested_qty: 4, days_of_cover: 5 })
  })

  it('downloads the catalogue as CSV', async () => {
    vi.mocked(queryOne).mockResolvedValue({ name: 'Acme Tools' })
    vi.mocked(queryMany).mockResolvedValue([row])
    const res = await get('?format=csv')
    expect(res.headers.get('Content-Type')).toContain('text/csv')
    expect(res.headers.get('Content-Disposition')).toMatch(/Catalogue_Acme-Tools_[\d-]{10}\.csv/)
    const lines = (await res.text()).split('\r\n')
    expect(lines[0]).toBe('sku,supplier_sku,product,variant,list_price,discount_pct,unit_cost,gst_inclusive,purchase_unit,purchase_unit_factor,moq,lead_time_days,preferred,notes')
    expect(lines[1]).toBe('DR-1,AC-9,"Drill, 18V",,,,100.00,no,box,10,2,7,yes,')
  })

  it('has the list price and its discount in the file', async () => {
    vi.mocked(queryOne).mockResolvedValue({ name: 'Acme' })
    vi.mocked(queryMany).mockResolvedValue([{ ...row, unit_cost: '60', list_price: '100.0000', discount_pct: '40.0000' }])
    const lines = (await (await get('?format=csv')).text()).split('\r\n')
    expect(lines[1]).toBe('DR-1,AC-9,"Drill, 18V",,100,40,60.00,no,box,10,2,7,yes,')
  })

  it('leaves the GST column out abroad', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    vi.mocked(queryOne).mockResolvedValue({ name: 'Acme' })
    vi.mocked(queryMany).mockResolvedValue([row])
    const lines = (await (await get('?format=csv')).text()).split('\r\n')
    expect(lines[0]).toBe('sku,supplier_sku,product,variant,list_price,discount_pct,unit_cost,purchase_unit,purchase_unit_factor,moq,lead_time_days,preferred,notes')
    expect(lines[1]).toBe('DR-1,AC-9,"Drill, 18V",,,,100.00,box,10,2,7,yes,')
  })

  it('returns 500 when the query fails', async () => {
    vi.mocked(queryOne).mockResolvedValue({ name: 'Acme' })
    vi.mocked(queryMany).mockRejectedValue(new Error('boom'))
    expect((await get()).status).toBe(500)
  })
})

describe('POST /api/admin/suppliers/[id]/catalogue', () => {
  it('needs inventory:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await post({ product_id: PROD, unit_cost: 5 })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:write')
  })

  it('rejects bad input before touching the database', async () => {
    expect((await post('not-json{')).status).toBe(400)
    expect((await post({ product_id: 'nope', unit_cost: 5 })).status).toBe(400)
    const bad = await post({ product_id: PROD, unit_cost: -1 })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toBe('supplierPriceFieldInvalid')
    expect((await (await post({ product_id: PROD })).json()).error).toBe('unitCostMustBeANonNegative')
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown supplier or a leaf of another product', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect((await post({ product_id: PROD, unit_cost: 5 })).status).toBe(404)
    vi.mocked(queryOne).mockResolvedValueOnce({ id: SUP }).mockResolvedValueOnce({ variant_id: VAR, sub_variant_id: null })
    const res = await post({ product_id: PROD, variant_id: VAR, sub_variant_id: SUB, unit_cost: 5 })
    expect(res.status).toBe(404)
    expect((await res.json()).error).toBe('subVariantNotFound')
  })

  it('returns 409 when the supplier already has the leaf', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: SUP }).mockResolvedValueOnce({ variant_id: null, sub_variant_id: null })
    const client = fakeClient({ id: 'ps-old' })
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await post({ product_id: PROD, unit_cost: 5 })
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'supplierLinkExists', id: 'ps-old' })
  })

  it('links a sub-variant leaf without its variant and makes it preferred', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: SUP }).mockResolvedValueOnce({ variant_id: VAR, sub_variant_id: SUB })
    const client = fakeClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await post({
      product_id: PROD, variant_id: VAR, sub_variant_id: SUB, unit_cost: '₹1,200.50', is_preferred: true, supplier_sku: ' AC-1 ',
    })
    expect(await res.json()).toEqual({ success: true, id: 'ps-new' })
    const sqls = client.query.mock.calls.map(c => String(c[0]))
    const insert = client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO product_suppliers'))!
    expect((insert[1] as unknown[]).slice(0, 5)).toEqual([PROD, null, SUB, SUP, 1200.5])
    expect((insert[1] as unknown[]).slice(-5)).toEqual(['AC-1', 'INR', 'manual', null, null])
    expect(sqls.some(s => s.includes('SET is_preferred = false'))).toBe(true)
    expect(sqls.some(s => s.includes('UPDATE product_sub_variants SET supplier_id'))).toBe(true)
    // A row an order wrote after the product was taken off makes way for the new link.
    const ended = client.query.mock.calls.find(c => String(c[0]).includes('SET is_active = false'))!
    expect(ended[1]).toEqual([SUP, PROD, null, SUB])
  })

  it("prices a new link in the store's currency abroad", async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
    vi.mocked(queryOne).mockResolvedValueOnce({ id: SUP }).mockResolvedValueOnce({ variant_id: VAR, sub_variant_id: SUB })
    const client = fakeClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    await post({ product_id: PROD, variant_id: VAR, sub_variant_id: SUB, unit_cost: '12.50' })
    const insert = client.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO product_suppliers'))!
    expect((insert[1] as unknown[]).slice(-4, -2)).toEqual(['EUR', 'manual'])
  })
})
