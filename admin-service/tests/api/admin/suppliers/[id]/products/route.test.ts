import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))
vi.mock('@/lib/i18n/content/staff', () => ({ STAFF_PRODUCT_LINE: [], localizeForStaff: vi.fn(async (rows: unknown[]) => rows) }))

import { DELETE, GET, POST } from '@admin/app/api/(admin)/admin/suppliers/[id]/products/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'

const SUP = '22222222-2222-4222-8222-222222222222'
const PROD = '33333333-3333-4333-8333-333333333333'
const VAR = '44444444-4444-4444-8444-444444444444'
const SUB = '55555555-5555-4555-8555-555555555555'
const params = (id = SUP) => ({ params: Promise.resolve({ id }) })
const get = (qs = '', id = SUP) => GET(new NextRequest(`http://localhost/x${qs}`), params(id))
const post = (body: unknown, id = SUP) =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), params(id))
const del = (qs: string, id = SUP) => DELETE(new NextRequest(`http://localhost/x${qs}`, { method: 'DELETE' }), params(id))
const error = async (res: Response) => [res.status, (await res.json()).error]

const row = {
  total: 12, id: 'ps1', product_id: PROD, variant_id: null, sub_variant_id: null, line_variant_id: null, product_name: 'Drill, 18V',
  variant_name: null, sub_variant_name: null, sku: 'DR-1', supplier_sku: 'AC-9', unit_cost: '100', currency: 'INR',
  gst_inclusive: false, moq: '2', lead_time_days: 7, is_preferred: false, purchase_unit: 'box', purchase_unit_factor: '10',
  effective_date: '2026-12-01', notes: null, gst: '18', hsn_code: '8467', mrp: '150', sell_unit_label: 'pc',
  sell_unit_dimension: 'count', stock: '5', inbound: '0', sold: '30', live: true, image_url: null,
  last_bought_price: null, last_bought_on: null, source: null,
}
const client = { query: vi.fn() }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
  vi.mocked(queryOne).mockReset().mockResolvedValue({ id: SUP })
  vi.mocked(queryMany).mockReset().mockResolvedValue([row])
  client.query.mockReset()
  vi.mocked(withTransaction).mockReset().mockImplementation(async (fn: any) => fn(client))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/admin/suppliers/[id]/products', () => {
  it('needs inventory:read', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await get()).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:read')
    expect(queryOne).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown or malformed supplier', async () => {
    expect(await error(await get('', 'nope'))).toEqual([404, 'supplierNotFound'])
    expect(queryOne).not.toHaveBeenCalled()
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await get()).status).toBe(404)
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('returns the first ten and how many there are, or the page asked for', async () => {
    const body = await (await get()).json()
    expect(body).toMatchObject({ total: 12, days: 30, rows: [{ id: 'ps1', product_name: 'Drill, 18V', unit_cost: 100, suggested_qty: 4 }] })
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual([SUP, 10, 0, []])
    await get('?page=3&limit=25')
    expect(vi.mocked(queryMany).mock.calls[1][1]).toEqual([SUP, 25, 50, []])
    await get('?page=-1&limit=9000')
    expect(vi.mocked(queryMany).mock.calls[2][1]).toEqual([SUP, 50, 0, []])
  })

  it('looks for every word typed, escaped', async () => {
    await get('?q=50%25_off%20%20drill')
    expect(vi.mocked(queryMany).mock.calls[0][1]?.[3]).toEqual(['%50\\%\\_off%', '%drill%'])
  })

  it('still says how many there are on a page past the end', async () => {
    vi.mocked(queryMany).mockResolvedValue([{ total: 12, product_id: null }])
    expect(await (await get('?page=9')).json()).toMatchObject({ rows: [], total: 12 })
  })

  it('says how each product got on the list, and when it was last bought', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      { ...row, source: 'manual', last_bought_price: '95.5', last_bought_on: '2026-11-02' },
      { ...row, source: 'price_list' },
      { ...row, notes: 'Auto-synced from PO PO-7', last_bought_on: '2026-11-02' },
      { ...row, id: null, last_bought_on: '2026-07-01' },
      { ...row, notes: 'Auto-synced from PO PO-9' },
      row,
    ])
    const { rows } = await (await get()).json()
    expect(rows.map((r: { origin: string }) => r.origin)).toEqual(['added', 'price_list', 'bought', 'bought', 'ordered', 'added'])
    expect(rows[0]).toMatchObject({ last_bought_price: 95.5, last_bought_on: '2026-11-02' })
    expect(rows[3].id).toBeNull()
  })

  it('counts without loading the products', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: SUP }).mockResolvedValueOnce({ n: 5000 })
    expect(await (await get('?count=1')).json()).toEqual({ total: 5000 })
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('suggests what runs out and can still be ordered', async () => {
    vi.mocked(queryMany).mockResolvedValue([row, { ...row, id: 'ps2', stock: '500' }, { ...row, id: 'ps3', live: false }])
    const { rows } = await (await get('?suggested=1')).json()
    expect(rows.map((r: { id: string }) => r.id)).toEqual(['ps1'])
  })

  it('offers all products for choosing, with those on the list marked and how many can still be added', async () => {
    const pick = { product_id: PROD, variant_id: null, sub_variant_id: SUB, product_name: 'Tee', variant_name: 'Red', sub_variant_name: 'M', sku: 'T-1', image_url: null }
    vi.mocked(queryMany).mockResolvedValue([{ ...pick, total: 31, free: 30, listed: true }, { ...pick, sub_variant_id: null, variant_id: VAR, total: 31, free: 30, listed: false }])
    const body = await (await get('?pick=1&q=tee&page=2')).json()
    expect(vi.mocked(queryMany).mock.calls[0][1]!.slice(0, 4)).toEqual([SUP, 10, 10, ['%tee%']])
    expect(body.total).toBe(31)
    expect(body.free).toBe(30)
    expect(body.rows).toEqual([{ ...pick, listed: true }, { ...pick, sub_variant_id: null, variant_id: VAR, listed: false }])
  })

  it('filters and sorts the choice as the product list does, by name when nothing is asked', async () => {
    vi.mocked(queryMany).mockResolvedValue([])
    await get(`?pick=1&brand_id=${PROD}&stock=low&is_active=false&sort=price&dir=desc`)
    const [sql, args] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('p.brand_id = ANY($5::uuid[])')
    expect(sql).toContain('p.stock_status = ANY($6::text[])')
    expect(sql).not.toContain('p.is_active = $')
    expect(sql).toMatch(/row_number\(\) OVER \(ORDER BY .+ DESC NULLS LAST, p\.id DESC\)/s)
    expect(args!.slice(4)).toEqual([[PROD], ['Low Stock']])
    await get('?pick=1')
    expect(vi.mocked(queryMany).mock.calls[1][0]).toContain('OVER (ORDER BY p.name ASC NULLS LAST, p.id DESC)')
  })

  it('names every product that matches the choice and is not on the list yet, for adding them at once', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      { product_id: PROD, variant_id: VAR, sub_variant_id: SUB, total: 5003 },
      { product_id: PROD, variant_id: VAR, sub_variant_id: null, total: 5003 },
    ])
    expect(await (await get(`?pick=1&keys=1&q=tee&brand_id=${PROD}`)).json()).toEqual({
      leaves: [
        { product_id: PROD, variant_id: null, sub_variant_id: SUB },
        { product_id: PROD, variant_id: VAR, sub_variant_id: null },
      ],
      more: 5001,
    })
    const [sql, args] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('WHERE NOT h.listed')
    expect(args!.slice(0, 5)).toEqual([SUP, 5000, 0, ['%tee%'], [PROD]])
  })

  it('names every product that matches the search, for taking them off at once', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      { product_id: PROD, variant_id: VAR, sub_variant_id: SUB, total: 5002 },
      { product_id: PROD, variant_id: VAR, sub_variant_id: null, total: 5002 },
    ])
    expect(await (await get('?keys=1&q=drill')).json()).toEqual({
      leaves: [
        { product_id: PROD, variant_id: null, sub_variant_id: SUB },
        { product_id: PROD, variant_id: VAR, sub_variant_id: null },
      ],
      more: 5000,
    })
    expect(vi.mocked(queryMany).mock.calls[0][1]).toEqual([SUP, ['%drill%'], 5000])
    vi.mocked(queryMany).mockResolvedValue([])
    expect(await (await get('?keys=1')).json()).toEqual({ leaves: [], more: 0 })
  })

  it('returns 500 when a query fails', async () => {
    vi.mocked(queryMany).mockRejectedValue(new Error('boom'))
    expect(await error(await get())).toEqual([500, 'internalServerError'])
  })
})

describe('POST /api/admin/suppliers/[id]/products', () => {
  it('needs inventory:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await post({ items: [{ product_id: PROD }] })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:write')
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('rejects nothing, too much and ids that are none', async () => {
    expect(await error(await post('not-json{'))).toEqual([400, 'invalidRequest'])
    expect(await error(await post({ items: [] }))).toEqual([400, 'invalidRequest'])
    expect(await error(await post({ items: Array.from({ length: 501 }, () => ({ product_id: PROD })) }))).toEqual([400, 'invalidRequest'])
    expect(await error(await post({ items: [{ product_id: PROD }, { product_id: 'nope' }] }))).toEqual([400, 'productNotFound'])
    expect(await error(await post({ items: [null] }))).toEqual([400, 'productNotFound'])
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown supplier and when none of the products can be bought', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await error(await post({ items: [{ product_id: PROD }] }))).toEqual([404, 'supplierNotFound'])
    client.query.mockResolvedValue({ rows: [{ known: 0, added: 0 }] })
    expect(await error(await post({ items: [{ product_id: PROD }] }))).toEqual([404, 'productNotFound'])
  })

  it('adds several at once, a sub-variant without its variant, and says how many were new', async () => {
    client.query.mockResolvedValue({ rows: [{ known: 2, added: 1 }] })
    const items = [{ product_id: PROD, variant_id: VAR, sub_variant_id: '' }, { product_id: PROD, variant_id: VAR, sub_variant_id: SUB }]
    expect(await (await post({ items })).json()).toEqual({ success: true, added: 1 })
    expect(client.query.mock.calls[0][1]).toEqual([SUP, [PROD, PROD], [VAR, null], [null, SUB]])
  })

  it('returns 500 when the transaction fails', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('boom'))
    expect((await post({ items: [{ product_id: PROD }] })).status).toBe(500)
  })
})

describe('POST { remove } /api/admin/suppliers/[id]/products', () => {
  it('needs inventory:write, and refuses nothing, too much, ids that are none and an unknown supplier', async () => {
    vi.mocked(requireAdminScope).mockResolvedValueOnce(NextResponse.json({}, { status: 403 }))
    expect((await post({ remove: [{ product_id: PROD }] })).status).toBe(403)
    expect(await error(await post({ remove: [] }))).toEqual([400, 'invalidRequest'])
    expect(await error(await post({ remove: Array.from({ length: 501 }, () => ({ product_id: PROD })) }))).toEqual([400, 'invalidRequest'])
    expect(await error(await post({ remove: [{ product_id: PROD }, { product_id: 'nope' }] }))).toEqual([400, 'productNotFound'])
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    expect(await error(await post({ remove: [{ product_id: PROD }] }))).toEqual([404, 'supplierNotFound'])
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('takes several off in one go, each once, and counts those that were not on the list', async () => {
    client.query.mockImplementation(async (sql: string, args: unknown[]) => ({
      rows: sql.includes('SELECT id, product_id') && args[0] === PROD && args[2] === SUB ? [{ id: 'ps1', product_id: PROD, variant_id: null, sub_variant_id: SUB, supplier_id: SUP, is_preferred: false }] : [],
      rowCount: 0,
    }))
    const remove = [{ product_id: PROD, sub_variant_id: SUB }, { product_id: PROD, variant_id: VAR, sub_variant_id: SUB }, { product_id: PROD, variant_id: VAR }]
    expect(await (await post({ remove })).json()).toEqual({ success: true, removed: 1, missing: 1 })
    expect(withTransaction).toHaveBeenCalledTimes(1)
    const reads = client.query.mock.calls.filter(([sql]) => String(sql).includes('SELECT id, product_id')).map(([, args]) => args)
    expect(reads).toEqual([[PROD, null, SUB, SUP], [PROD, VAR, null, SUP]])
    expect(client.query.mock.calls.some(([sql]) => String(sql).includes('removed_at = NOW()'))).toBe(true)
  })

  it('returns 500 when the transaction fails', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('boom'))
    expect(await error(await post({ remove: [{ product_id: PROD }] }))).toEqual([500, 'internalServerError'])
  })
})

describe('DELETE /api/admin/suppliers/[id]/products', () => {
  it('needs inventory:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await del(`?product_id=${PROD}`)).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:write')
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('returns 400 without a product and 404 for an unknown supplier', async () => {
    expect(await error(await del(''))).toEqual([400, 'productNotFound'])
    expect(await error(await del(`?product_id=${PROD}&variant_id=nope`))).toEqual([400, 'productNotFound'])
    vi.mocked(queryOne).mockResolvedValue(null)
    expect(await error(await del(`?product_id=${PROD}`))).toEqual([404, 'supplierNotFound'])
  })

  it('closes the link and remembers that it was taken off', async () => {
    client.query.mockImplementation(async (sql: string) => ({
      rows: sql.includes('SELECT id, product_id')
        ? [{ id: 'ps1', product_id: PROD, variant_id: null, sub_variant_id: SUB, supplier_id: SUP, is_preferred: false }]
        : [],
    }))
    expect(await (await del(`?product_id=${PROD}&variant_id=${VAR}&sub_variant_id=${SUB}`)).json()).toEqual({ success: true })
    const [read, close] = client.query.mock.calls
    expect(read[1]).toEqual([PROD, null, SUB, SUP])
    expect(String(close[0])).toContain('removed_at = NOW()')
    expect(close[1]).toEqual([SUP, PROD, null, SUB])
  })

  it('writes a closed link for a product known from older orders alone; 404 when it is not on the list', async () => {
    client.query.mockImplementation(async (sql: string) => ({ rows: [], rowCount: sql.includes('INSERT INTO') ? 1 : 0 }))
    expect((await del(`?product_id=${PROD}`)).status).toBe(200)
    expect(client.query.mock.calls[1][1]).toEqual([SUP, PROD, null, null])
    client.query.mockResolvedValue({ rows: [], rowCount: 0 })
    expect(await error(await del(`?product_id=${PROD}`))).toEqual([404, 'supplierLinkNotFound'])
  })

  it('returns 500 when the transaction fails', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('boom'))
    expect((await del(`?product_id=${PROD}`)).status).toBe(500)
  })
})
