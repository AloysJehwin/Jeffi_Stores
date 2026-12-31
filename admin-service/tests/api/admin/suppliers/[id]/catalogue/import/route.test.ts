import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/i18n/api-text', () => ({ adminApi: vi.fn(async (k: string) => k) }))

import { POST } from '@admin/app/api/(admin)/admin/suppliers/[id]/catalogue/import/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryMany, queryOne, withTransaction } from '@/lib/shared/db'

const SUP = '22222222-2222-4222-8222-222222222222'
const PROD = '33333333-3333-4333-8333-333333333333'
const SAW = '77777777-7777-4777-8777-777777777777'
const post = (body: unknown, id = SUP) =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })

const current = [
  {
    id: 'ps1', product_id: PROD, variant_id: null, sub_variant_id: null, supplier_id: SUP, unit_cost: '100', gst_inclusive: false,
    purchase_unit: null, purchase_unit_factor: '1', moq: '2', lead_time_days: null, is_preferred: false, notes: null,
    supplier_sku: 'AC-9', product_name: 'Drill', leaf_name: null,
  },
]
const leaves = [{ product_id: SAW, variant_id: null, sub_variant_id: null, sku: 'SAW-2', product_name: 'Saw', leaf_name: null }]
const rowsFor = (sql: string) => (sql.includes('ANY($1::text[])') ? leaves : sql.includes('leaf_name') ? current : [])

// Line 2 updates the drill's price (matched by the supplier's code), 3 adds the saw (by our SKU), 4 repeats it,
// 5 has no usable price, 6 matches nothing.
const CSV = ['sku,supplier_sku,unit_cost,moq', 'DR-1,AC-9,110,2', 'SAW-2,,80,', 'SAW-2,,81,', 'BAD-1,,abc,', ',AC-7,50,'].join('\n')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdminScope).mockResolvedValue({ adminId: 'a1' } as never)
  vi.mocked(queryOne).mockResolvedValue({ id: SUP })
  vi.mocked(queryMany).mockImplementation((async (sql: string) => rowsFor(sql)) as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/admin/suppliers/[id]/catalogue/import', () => {
  it('needs inventory:write', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({}, { status: 403 }))
    expect((await post({ csv: CSV })).status).toBe(403)
    expect(requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'inventory:write')
  })

  it('rejects a missing file or one it cannot use', async () => {
    expect((await post({})).status).toBe(400)
    const noKey = await post({ csv: 'name,price\nDrill,10' })
    expect(noKey.status).toBe(400)
    expect((await noKey.json()).fatal).toBe('noKey')
    expect((await (await post({ csv: 'sku,unit_cost' })).json()).fatal).toBe('empty')
  })

  it('returns 404 for an unknown supplier', async () => {
    vi.mocked(queryOne).mockResolvedValue(null)
    expect((await post({ csv: CSV })).status).toBe(404)
  })

  it('previews each line without writing', async () => {
    const body = await (await post({ csv: CSV })).json()
    expect(body.counts).toEqual({ new: 1, update: 1, same: 0, error: 3 })
    expect(body.planned.map((p: { status: string; error: string | null }) => p.error ?? p.status)).toEqual([
      'update', 'new', 'duplicate', 'unit_cost', 'noMatch',
    ])
    expect(body.planned[0]).toMatchObject({ line: 2, changes: ['unit_cost'], unit_cost: 110, old_unit_cost: 100 })
    expect(withTransaction).not.toHaveBeenCalled()
  })

  it('takes a list price and a discount in place of the buying price', async () => {
    const csv = ['sku,supplier_sku,list_price,discount', ',AC-9,200,45', 'SAW-2,,100,40%'].join('\n')
    const body = await (await post({ csv })).json()
    expect(body.counts).toEqual({ new: 1, update: 1, same: 0, error: 0 })
    expect(body.planned.map((p: { unit_cost: number }) => p.unit_cost)).toEqual([110, 60])
  })

  it('applies the plan in one transaction', async () => {
    const client = {
      query: vi.fn(async (sql: string, _params?: unknown[]) => ({ rows: sql.includes('INSERT INTO') ? [{ id: 'ps-new' }] : rowsFor(sql) })),
    }
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const body = await (await post({ csv: CSV, apply: true })).json()
    expect(body).toMatchObject({ success: true, added: 1, updated: 1 })
    const inserts = client.query.mock.calls.filter(c => String(c[0]).includes('INSERT INTO product_suppliers'))
    expect(inserts).toHaveLength(2)
    // The new link says where it came from; a new price keeps what its link said.
    expect(inserts.filter(c => (c[1] as unknown[]).includes('price_list'))).toHaveLength(1)
  })

  it('returns 500 when the database fails', async () => {
    vi.mocked(queryMany).mockRejectedValue(new Error('boom'))
    expect((await post({ csv: CSV })).status).toBe(500)
  })
})
