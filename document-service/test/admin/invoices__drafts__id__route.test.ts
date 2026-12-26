import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/catalog/gst', () => ({
  isInterState: vi.fn(),
  calculateGST: vi.fn(),
  round2: (n: number) => Math.round(n * 100) / 100,
}))

vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: true }),
  getSiteControls: vi.fn(),
  getBusinessValues: async () => ({ businessStateCode: '33' }),
}))

// ---------------------------------------------------------------------------
// Import handlers AFTER mocks
// ---------------------------------------------------------------------------

import { GET, PATCH, DELETE } from '@/app/api/(admin)/admin/invoices/drafts/[id]/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { isInterState, calculateGST } from '@/lib/catalog/gst'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { TAXED_US, taxReads, taxedTotal } from './_taxed'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN = { adminId: 'admin-1', id: 'admin-1', role: 'super_admin', scopes: ['invoices'] }
const DRAFT_ID = '550e8400-e29b-41d4-a716-446655440001'

function makeReq(method = 'GET', body?: unknown) {
  const opts: RequestInit = { method }
  if (body !== undefined) {
    opts.headers = { 'Content-Type': 'application/json' }
    opts.body = JSON.stringify(body)
  }
  return new NextRequest(new Request(`http://localhost/api/admin/invoices/drafts/${DRAFT_ID}`, opts))
}

const DRAFT_ORDER = { id: DRAFT_ID, status: 'draft' }

const VALID_PATCH_BODY = {
  customerName: 'Draft Customer',
  customerPhone: '9876543210',
  customerEmail: 'draft@example.com',
  addressLine1: '1 Draft St',
  addressLine2: null,
  city: 'Chennai',
  state: 'Tamil Nadu',
  postalCode: '600001',
  buyerGstin: null,
  paymentMode: 'cash',
  notes: null,
  items: [
    {
      product_id: null,
      product_name: 'Draft Item',
      product_sku: 'DFT',
      variant_id: null,
      sub_variant_id: null,
      unit_price: '50',
      quantity: '1',
      gst_rate: '18',
      discount_pct: '0',
    },
  ],
}

function makeTransactionClient() {
  return {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  }
}

// ---------------------------------------------------------------------------
// GET tests
// ---------------------------------------------------------------------------

describe('GET /api/admin/invoices/drafts/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryOne).mockResolvedValue({
      ...DRAFT_ORDER,
      address_line1: '1 Draft St',
      city: 'Chennai',
      state: 'Tamil Nadu',
      postal_code: '600001',
    } as any)
    vi.mocked(queryMany).mockResolvedValue([{ id: 'item-1', product_name: 'Draft Item' }] as any)
  })

  it('returns 401 when not authenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    const res = await GET(makeReq(), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    const res = await GET(makeReq(), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(403)
  })

  it('returns 404 when draft not found', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    const res = await GET(makeReq(), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.error).toBe('Draft not found')
  })

  it('returns order and items on happy path', async () => {
    const res = await GET(makeReq(), { params: Promise.resolve({ id: DRAFT_ID }) })
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json).toHaveProperty('order')
    expect(json).toHaveProperty('items')
    expect(json.items).toHaveLength(1)
  })

  it('returns 500 on DB error', async () => {
    vi.mocked(queryOne).mockRejectedValue(new Error('DB down'))
    const res = await GET(makeReq(), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(500)
  })
})

// ---------------------------------------------------------------------------
// PATCH tests
// ---------------------------------------------------------------------------

describe('PATCH /api/admin/invoices/drafts/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryOne).mockResolvedValue(DRAFT_ORDER as any)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeTransactionClient()))
    // Re-setup lib mocks cleared by resetAllMocks
    vi.mocked(isInterState).mockReturnValue(false)
    vi.mocked(calculateGST).mockReturnValue({ taxableAmount: 84.75, cgst: 7.63, sgst: 7.63, igst: 0 } as any)
  })

  it('returns 401 when not authenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    const res = await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    const res = await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(403)
  })

  it('returns 404 when draft not found', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    const res = await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(404)
  })

  it('returns 400 when order is not a draft', async () => {
    vi.mocked(queryOne).mockResolvedValue({ id: DRAFT_ID, status: 'invoiced' } as any)
    const res = await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toMatch(/draft/)
  })

  it('returns 400 when customerName is missing', async () => {
    const body = { ...VALID_PATCH_BODY, customerName: '' }
    const res = await PATCH(makeReq('PATCH', body), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.fields?.customerName).toMatch(/Customer name is required/)
  })

  it('updates draft and returns success', async () => {
    const res = await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
  })

  it('keeps the discounts, delivery, fee and services of the order it corrects in the total', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...DRAFT_ORDER, discount_amount: '10.00', business_discount_amount: '5.00', shipping_amount: '40.00', cod_fee_amount: '20.00', addons_amount: '118.00' } as any)
    const client = makeTransactionClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const total = async (items: unknown[]) => {
      client.query.mockClear()
      await PATCH(makeReq('PATCH', { ...VALID_PATCH_BODY, items }), { params: Promise.resolve({ id: DRAFT_ID }) })
      const sums = client.query.mock.calls.find((c: any[]) => /UPDATE orders SET[\s\S]*total_amount/.test(c[0]))!
      return [sums[1][5], sums[1][11]]
    }
    expect(await total([{ ...VALID_PATCH_BODY.items[0], quantity: '2' }])).toEqual([100, 263])
    // A discount never eats into the paid services.
    expect(await total([])).toEqual([0, 163])
  })

  it('works the sales tax of an American store out again', async () => {
    vi.mocked(getSiteControls).mockResolvedValueOnce({ region: TAXED_US } as any)
    const query = taxReads()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn({ query }))
    await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(taxedTotal(query, 'orders')).toEqual({ id: DRAFT_ID, total: 107.25 })
  })

  it('handles empty items array (clears line items)', async () => {
    const body = { ...VALID_PATCH_BODY, items: [] }
    const res = await PATCH(makeReq('PATCH', body), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(200)
  })

  it('sets payment_status to unpaid when paymentMode is credit', async () => {
    const body = { ...VALID_PATCH_BODY, paymentMode: 'credit' }
    const client = makeTransactionClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))

    const res = await PATCH(makeReq('PATCH', body), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(200)
    // Verify query was called with 'unpaid'
    const updateCall = client.query.mock.calls.find(
      (args: any[]) => typeof args[0] === 'string' && args[0].includes('payment_status = ')
    )
    expect(updateCall).toBeDefined()
    expect(updateCall![1]).toContain('unpaid')
  })

  it('keeps how a paid invoice was paid; credit says no way', async () => {
    const kept = async (paymentMode: string) => {
      const client = makeTransactionClient()
      vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
      expect((await PATCH(makeReq('PATCH', { ...VALID_PATCH_BODY, paymentMode }), { params: Promise.resolve({ id: DRAFT_ID }) })).status).toBe(200)
      const [sql, values] = client.query.mock.calls.find((c: any[]) => /UPDATE orders SET[\s\S]*paid_via/.test(c[0]))!
      return values[Number(/paid_via = \$(\d+)/.exec(sql)![1]) - 1]
    }
    expect([await kept('upi'), await kept('credit')]).toEqual(['upi', null])
  })

  it('uses IGST when buyer has GSTIN and is inter-state', async () => {
    const { isInterState } = await import('@/lib/catalog/gst')
    vi.mocked(isInterState).mockReturnValue(true)

    const body = { ...VALID_PATCH_BODY, buyerGstin: '27AABCU9603R1ZM', state: 'Maharashtra' }
    const res = await PATCH(makeReq('PATCH', body), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(200)
  })

  it("splits GST by the buyer's state without a GSTIN too", async () => {
    const client = makeTransactionClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await PATCH(makeReq('PATCH', { ...VALID_PATCH_BODY, state: 'Maharashtra' }), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(200)
    expect(client.query.mock.calls.find((a: any[]) => String(a[0]).includes('UPDATE orders SET'))![1][4]).toBe(true)
  })

  it("keeps the buyer typed apart from the consignee, taxed in a registered buyer's state, and reopens it as typed", async () => {
    const client = makeTransactionClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const billTo = { name: 'Bengaluru Traders', phone: '9000000002', email: 'accounts@traders.test', addressLine1: '1 MG Road', city: 'Bengaluru', state: 'Karnataka', postalCode: '560001' }
    const res = await PATCH(makeReq('PATCH', { ...VALID_PATCH_BODY, buyerGstin: '29AAAPS1234S1ZH', billTo }), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(200)
    const calls = client.query.mock.calls as any[][]
    expect(calls.find(a => String(a[0]).includes('UPDATE orders SET'))![1].slice(0, 5)).toEqual([
      'Bengaluru Traders', '9000000002', 'accounts@traders.test', '29AAAPS1234S1ZH', true,
    ])
    expect(calls.find(a => String(a[0]).includes('SET billing_address_snapshot = n.j'))![1]).toEqual([
      'Bengaluru Traders', '9000000002', '1 MG Road', null, 'Bengaluru', 'Karnataka', '560001', DRAFT_ID, null, null,
    ])
    expect(calls.find(a => String(a[0]).includes('SET shipping_address_snapshot = n.j'))![1][7]).toBe('9876543210')

    client.query.mockClear()
    await PATCH(makeReq('PATCH', { ...VALID_PATCH_BODY, billTo: null }), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect((client.query.mock.calls as any[][]).filter(a => String(a[0]).includes('SET billing_address_id = o.shipping_address_id'))).toHaveLength(1)
    client.query.mockClear()
    await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect((client.query.mock.calls as any[][]).filter(a => /UPDATE orders o SET billing_address|WITH made AS/.test(String(a[0])))).toHaveLength(0)
  })

  it('returns 500 on transaction failure', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('TX error'))
    const res = await PATCH(makeReq('PATCH', VALID_PATCH_BODY), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(500)
  })
})

// ---------------------------------------------------------------------------
// DELETE tests
// ---------------------------------------------------------------------------

describe('DELETE /api/admin/invoices/drafts/[id]', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(queryOne).mockResolvedValue(DRAFT_ORDER as any)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeTransactionClient()))
  })

  it('returns 401 when not authenticated', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    const res = await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    vi.mocked(hasScope).mockReturnValue(false)
    const res = await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(403)
  })

  it('returns 404 when draft not found', async () => {
    vi.mocked(queryOne).mockResolvedValue(null as any)
    const res = await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(404)
  })

  it('returns 400 when order is not a draft', async () => {
    vi.mocked(queryOne).mockResolvedValue({ id: DRAFT_ID, status: 'invoiced' } as any)
    const res = await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toMatch(/draft/)
  })

  it('deletes draft and returns success', async () => {
    const res = await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })
    const json = await res.json()
    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
  })

  it('deletes items and the order, then any orphaned addresses, inside the transaction', async () => {
    const client = makeTransactionClient()
    client.query.mockImplementation(async (sql: string) =>
      sql.includes('shipping_address_id, billing_address_id') ? { rows: [{ shipping_address_id: 'a1', billing_address_id: null }] } : { rows: [] }
    )
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))

    await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })

    const deleteCalls = client.query.mock.calls.filter(
      (args: any[]) => typeof args[0] === 'string' && args[0].trim().startsWith('DELETE')
    )
    expect(deleteCalls.length).toBeGreaterThanOrEqual(3)
    expect(deleteCalls.findIndex((c: any[]) => c[0].includes('FROM orders '))).toBeLessThan(deleteCalls.findIndex((c: any[]) => c[0].includes('FROM addresses')))
  })

  it('returns 500 on transaction failure', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('TX error'))
    const res = await DELETE(makeReq('DELETE'), { params: Promise.resolve({ id: DRAFT_ID }) })
    expect(res.status).toBe(500)
  })
})
