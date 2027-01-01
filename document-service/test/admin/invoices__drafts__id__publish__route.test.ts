import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn().mockReturnValue(true) }))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  withTransaction: vi.fn(),
}))
// How the corrected invoice's difference is booked runs on a database: store-core's stock-correction test, both copies.
vi.mock('../../src/lib/invoice-stock', async orig => ({
  ...(await orig<typeof import('../../src/lib/invoice-stock')>()),
  piecesOnLines: vi.fn(),
  bookStockCorrection: vi.fn(),
}))

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import { POST } from '@/app/api/(admin)/admin/invoices/drafts/[id]/publish/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, withTransaction } from '@/lib/shared/db'
import { InsufficientStockError } from '@/lib/orders/inventory-deduct'
import { bookStockCorrection, piecesOnLines } from '../../src/lib/invoice-stock'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQueryOne = vi.mocked(queryOne)
const mockWithTransaction = vi.mocked(withTransaction)

const admin = { adminId: 'admin-1', role: 'super_admin', scopes: ['invoices:write'] }

function makeRequest() {
  return new NextRequest('http://localhost/api/admin/invoices/drafts/draft-1/publish', {
    method: 'POST',
    headers: { cookie: 'admin_sid=valid' },
  })
}

const params = { params: Promise.resolve({ id: 'draft-1' }) }

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('POST /api/admin/invoices/drafts/[id]/publish', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockHasScope.mockReturnValue(true)
  })

  it('returns 401 when not authenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toBe('Unauthorized')
  })

  it('returns 403 when scope is missing', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockHasScope.mockReturnValue(false)
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toBe('Insufficient permissions')
  })

  it('returns 404 when amendment draft not found', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne.mockResolvedValueOnce(null)
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe('Amendment draft not found')
  })

  it('returns 404 when original invoice not found', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne
      .mockResolvedValueOnce({ id: 'draft-1', draft_of_id: 'orig-1' }) // draft
      .mockResolvedValueOnce(null) // original
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe('Original invoice not found')
  })

  it('refuses when the invoice has been registered for e-invoicing meanwhile', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne
      .mockResolvedValueOnce({ id: 'draft-1', draft_of_id: 'orig-1' } as any)
      .mockResolvedValueOnce({ id: 'orig-1', irn: 'IRN1', irn_status: 'generated' } as any)
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(409)
    expect(mockWithTransaction).not.toHaveBeenCalled()
  })

  it('a corrected line stays the row its services and return hang on; new lines move over, those taken out go', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne
      .mockResolvedValueOnce({ id: 'draft-1', draft_of_id: 'orig-1' } as any)
      .mockResolvedValueOnce({ id: 'orig-1', addons_amount: '236.00' } as any)
    const row = (id: string, product_id: string | null, product_name = 'Drill', variant_id: string | null = null) => ({ id, product_id, variant_id, sub_variant_id: null, product_name })
    const saved: Record<string, any[]> = {
      'orig-1': [row('o1', 'p1'), row('o2', 'p1', 'Drill', 'v1'), row('o3', 'p2'), row('o4', null, 'Freight')],
      'draft-1': [row('d1', 'p1', 'Drill', 'v1'), row('d2', null, 'Freight'), row('d3', null, 'Packing'), row('d4', 'p1')],
    }
    const calls: [string, any[]][] = []
    mockWithTransaction.mockImplementation(async (cb: any) =>
      cb({
        query: async (sql: string, p: any[] = []) => {
          calls.push([sql, p])
          return { rows: sql.startsWith('SELECT id, product_id') ? saved[p[0]] : [], rowCount: 1 }
        },
      })
    )
    expect((await POST(makeRequest(), params)).status).toBe(200)
    const of = (part: string) => calls.filter(c => c[0].includes(part)).map(c => c[1])
    expect(of('UPDATE order_items o SET')).toEqual([['o2', 'd1'], ['o4', 'd2'], ['o1', 'd4']])
    expect(of('SET order_id = $1')).toEqual([['orig-1', 'd3']])
    expect(of('DELETE FROM order_items')).toEqual([[['o3']]])
    // The lines alone are not its total: the paid services count too.
    expect(of('FROM order_item_addons WHERE order_id')).toEqual([['orig-1']])
    // Nobody has paid it yet? The transfer still awaited is for the new total, once that is written.
    expect(of('UPDATE payments p SET amount = o.total_amount')).toEqual([['orig-1']])
    const last = (part: string) => calls.map(c => c[0].includes(part)).lastIndexOf(true)
    expect(last('UPDATE payments p')).toBeGreaterThan(last('total_amount = GREATEST'))
  })

  it('refuses a correction that drops a line the customer has a digital title on', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne
      .mockResolvedValueOnce({ id: 'draft-1', draft_of_id: 'orig-1' } as any)
      .mockResolvedValueOnce({ id: 'orig-1' } as any)
    const client = {
      query: vi.fn(async (sql: string, p: any[] = []) => ({
        rows: sql.startsWith('SELECT id, product_id')
          ? p[0] === 'orig-1' ? [{ id: 'o1', product_id: 'p1', variant_id: null, sub_variant_id: null, product_name: 'Course', unit: null }] : []
          : sql.includes('vault_entitlements') ? [{ product_name: 'Course', title: true }] : [],
        rowCount: 1,
      })),
    }
    mockWithTransaction.mockImplementation(async (cb: any) => cb(client))
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/^“Course” can’t be taken off the invoice: .*Revoke the access/)
    expect(client.query.mock.calls.filter(c => c[0].startsWith('DELETE'))).toEqual([])
  })

  it('publishes the amendment: updates original, moves the lines, deletes draft', async () => {
    mockAuth.mockResolvedValue(admin as any)
    const draft = {
      id: 'draft-1',
      draft_of_id: 'orig-1',
      total_amount: 100,
      subtotal: 90,
      tax_amount: 10,
      discount_amount: 0,
      taxable_amount: 90,
      cgst_amount: 5,
      sgst_amount: 5,
      igst_amount: 0,
      notes: 'amended',
    }
    const original = { id: 'orig-1' }
    mockQueryOne.mockResolvedValueOnce(draft as any).mockResolvedValueOnce(original as any)

    const clientQuery = vi.fn().mockResolvedValue({ rows: [], rowCount: 1 })
    mockWithTransaction.mockImplementation(async (cb: any) => cb({ query: clientQuery }))

    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.orderId).toBe('orig-1')

    // Line check, UPDATE original, the lines of both, what is still to be paid, DELETE draft, then the draft lock closes
    expect(clientQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE draft_locks SET closed_at'), expect.anything())
    expect(clientQuery).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE orders SET'),
      expect.arrayContaining([100, 'orig-1'])
    )
    expect(clientQuery).toHaveBeenNthCalledWith(6, expect.stringContaining('DELETE FROM orders WHERE id = $1'), [
      'draft-1',
    ])
    // The tax a store abroad charges comes over from the draft, by its id.
    expect(clientQuery.mock.calls[1][0]).toContain('(tax_lines, prices_include_tax) = (SELECT d.tax_lines, d.prices_include_tax FROM orders d WHERE d.id = $16)')
    expect(clientQuery.mock.calls[1][1][15]).toBe('draft-1')
    // So does its address, unless the original's was changed meanwhile.
    expect(clientQuery.mock.calls[1][0]).toMatch(/CASE WHEN moved THEN orders\.shipping_address_snapshot ELSE d\.shipping_address_snapshot END/)
    expect(clientQuery.mock.calls[1][0]).toMatch(/invoice_corrected_at\s+= NOW\(\)/)
  })

  it("books the stock difference of the invoice around its lines' move, or refuses in the sale's words", async () => {
    mockAuth.mockResolvedValue(admin as any)
    const found = () =>
      mockQueryOne.mockResolvedValueOnce({ id: 'draft-1', draft_of_id: 'orig-1' } as any).mockResolvedValueOnce({ id: 'orig-1' } as any)
    found()
    const held = new Map()
    vi.mocked(piecesOnLines).mockResolvedValue(held)
    const client = { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 1 }) }
    mockWithTransaction.mockImplementation(async (cb: any) => cb(client))
    expect((await POST(makeRequest(), params)).status).toBe(200)
    expect(piecesOnLines).toHaveBeenCalledWith(client, 'orig-1')
    expect(bookStockCorrection).toHaveBeenCalledWith(client, 'orig-1', held)
    const at = (part: string) => client.query.mock.invocationCallOrder[client.query.mock.calls.findIndex(c => String(c[0]).includes(part))]
    expect(vi.mocked(piecesOnLines).mock.invocationCallOrder[0]).toBeLessThan(at('SELECT id, product_id'))
    expect(vi.mocked(bookStockCorrection).mock.invocationCallOrder[0]).toBeLessThan(at('DELETE FROM orders WHERE id = $1'))

    found()
    vi.mocked(bookStockCorrection).mockRejectedValueOnce(
      new InsufficientStockError('Insufficient stock for "Drill" — available: 0, required: 2', 'Sorry')
    )
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'Insufficient stock for "Drill" — available: 0, required: 2', code: 'OUT_OF_STOCK' })
  })

  it('returns 500 with the error message when the transaction throws', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne
      .mockResolvedValueOnce({ id: 'draft-1', draft_of_id: 'orig-1' } as any)
      .mockResolvedValueOnce({ id: 'orig-1' } as any)
    mockWithTransaction.mockRejectedValue(new Error('db exploded'))

    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('db exploded')
  })

  it('returns 500 with fallback message when the error has no message', async () => {
    mockAuth.mockResolvedValue(admin as any)
    mockQueryOne.mockRejectedValueOnce({})
    const res = await POST(makeRequest(), params)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('Internal server error')
  })
})
