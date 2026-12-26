import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/catalog/gst', () => ({
  isInterState: vi.fn().mockReturnValue(false),
  calculateGST: vi.fn().mockReturnValue({ taxableAmount: 80, cgst: 7.2, sgst: 7.2, igst: 0 }),
  round2: (n: number) => Math.round(n * 100) / 100,
}))

vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: true }),
  getBusinessValues: async () => ({ businessStateCode: '22' }),
  // Undefined unless a test sets it: the region read falls back to India.
  getSiteControls: vi.fn(),
}))

import { GET, POST } from '@/app/api/(admin)/admin/invoices/drafts/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryMany, withTransaction } from '@/lib/shared/db'
import { isInterState } from '@/lib/catalog/gst'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { defaultsForCountry } from '@jeffi/i18n'
import { TAXED_US, taxReads, taxedTotal } from './_taxed'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQueryMany = vi.mocked(queryMany)
const mockWithTx = vi.mocked(withTransaction)
const mockIsInterState = vi.mocked(isInterState)

const admin = { adminId: 'a1', username: 'admin', role: 'super_admin', scopes: ['invoices'] }

function makeGetReq() {
  return new NextRequest('http://localhost/api/admin/invoices/drafts')
}
function makePostReq(body: any) {
  return new NextRequest('http://localhost/api/admin/invoices/drafts', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/admin/invoices/drafts', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(403)
  })

  it('returns drafts on happy path', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const drafts = [{ id: 'o1', order_number: 'DFT-001', customer_name: 'John' }]
    mockQueryMany.mockResolvedValue(drafts)
    const res = await GET(makeGetReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.drafts).toEqual(drafts)
  })

  it('returns 500 when queryMany throws', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockQueryMany.mockRejectedValue(new Error('DB connection lost'))
    const res = await GET(makeGetReq())
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('DB connection lost')
  })
})

describe('POST /api/admin/invoices/drafts', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await POST(makePostReq({ customerName: 'John' }))
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(false)
    const res = await POST(makePostReq({ customerName: 'John' }))
    expect(res.status).toBe(403)
  })

  it('returns 400 when customerName missing', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const res = await POST(makePostReq({}))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.fields?.customerName).toMatch(/Customer name is required/)
  })

  it('creates draft order on happy path', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const mockClient = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'addr-1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'ord-1', order_number: 'DFT-123' }] }),
    }
    mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
    const res = await POST(
      makePostReq({
        customerName: 'John Doe',
        customerPhone: '9999999999',
        items: [],
      })
    )
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.draftId).toBe('ord-1')
  })

  it('processes line items and inserts order_items rows', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const mockClient = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'addr-1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'ord-1', order_number: 'DFT-456' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] }),
    }
    mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
    const res = await POST(
      makePostReq({
        customerName: 'Jane',
        items: [
          {
            product_id: '11111111-1111-4111-8111-111111111111',
            product_name: 'Bolt',
            product_sku: 'B1',
            quantity: '2',
            unit_price: '100',
            gst_rate: '18',
          },
          {
            product_id: '22222222-2222-4222-8222-222222222222',
            product_name: 'Nut',
            product_sku: 'N1',
            quantity: '5',
            unit_price: '50',
            discount_pct: '10',
            gst_rate: '5',
          },
        ],
      })
    )
    expect(res.status).toBe(200)
    const itemInserts = mockClient.query.mock.calls.filter(
      (args: any[]) => typeof args[0] === 'string' && args[0].includes('INSERT INTO order_items')
    )
    expect(itemInserts).toHaveLength(2)
  })

  it('handles IGST path when buyerGstin and inter-state', async () => {
    mockIsInterState.mockReturnValueOnce(true)
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const mockClient = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'addr-1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'ord-2', order_number: 'DFT-789' }] }),
    }
    mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
    const res = await POST(
      makePostReq({
        customerName: 'Corp Ltd',
        buyerGstin: '27AABCS1429B1Z5',
        state: 'Maharashtra',
        items: [{ product_name: 'Item A', quantity: '1', unit_price: '200', gst_rate: '18' }],
      })
    )
    expect(res.status).toBe(200)
    expect((await res.json()).success).toBe(true)
  })

  // Answers by the shape of the statement.
  const shapedClient = () => ({
    query: vi.fn(async (sql: string) =>
      sql.includes('RETURNING id, order_number') ? { rows: [{ id: 'ord-3', order_number: 'DFT-790' }] }
        : sql.includes("'shipping', $8, $9") ? { rows: [{ id: 'addr-1' }] }
          : { rows: [] }
    ),
  })
  const orderInsert = (c: ReturnType<typeof shapedClient>) => c.query.mock.calls.find(a => a[0].includes('INSERT INTO orders')) as any[]

  it("splits GST by the buyer's state without a GSTIN too", async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const mockClient = shapedClient()
    mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
    const res = await POST(
      makePostReq({ customerName: 'Walk-in', state: 'Maharashtra', items: [{ product_name: 'Item A', quantity: '1', unit_price: '200', gst_rate: '18' }] })
    )
    expect(res.status).toBe(200)
    expect(orderInsert(mockClient)[1][11]).toBe(true)
  })

  it("keeps a separate buyer as the draft's customer with its own billing address, taxed in a registered buyer's state", async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const mockClient = shapedClient()
    mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
    const billTo = { name: 'Raipur Traders', phone: '9000000002', email: 'accounts@traders.test', addressLine1: '1 GE Road', city: 'Raipur', state: 'Chhattisgarh', postalCode: '492001' }
    const res = await POST(
      makePostReq({
        customerName: 'Site office', customerPhone: '9000000001', customerEmail: 'site@traders.test', state: 'Maharashtra',
        buyerGstin: '22AAAPS1234S1ZH', billTo, items: [{ product_name: 'Item A', quantity: '1', unit_price: '200', gst_rate: '18' }],
      })
    )
    expect(res.status).toBe(200)
    const params = orderInsert(mockClient)[1]
    expect([params[1], params[2], params[3], params[11], params[12]]).toEqual(['Raipur Traders', '9000000002', 'accounts@traders.test', false, '22AAAPS1234S1ZH'])
    expect(mockClient.query.mock.calls.find(a => a[0].includes("'shipping', $8, $9"))![1].slice(0, 7)).toEqual([
      'Site office', '', null, '', 'Maharashtra', '', '9000000001',
    ])
    expect(mockClient.query.mock.calls.find(a => a[0].includes('WITH made AS'))![1]).toEqual([
      'Raipur Traders', '9000000002', '1 GE Road', null, 'Raipur', 'Chhattisgarh', '492001', 'ord-3', null, null,
    ])
  })

  it('sets payment_status to unpaid when paymentMode is credit', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const mockClient = {
      query: vi
        .fn()
        .mockResolvedValueOnce({ rows: [{ id: 'addr-1' }] })
        .mockResolvedValueOnce({ rows: [{ id: 'ord-3', order_number: 'DFT-CR1' }] }),
    }
    mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
    const res = await POST(
      makePostReq({
        customerName: 'Credit Customer',
        paymentMode: 'credit',
        items: [],
      })
    )
    expect(res.status).toBe(200)
    const orderInsertCall = mockClient.query.mock.calls.find(
      (args: any[]) => typeof args[0] === 'string' && args[0].includes('INSERT INTO orders')
    )
    expect(orderInsertCall).toBeDefined()
    expect(orderInsertCall![1]).toContain('unpaid')
  })

  it('keeps how a paid invoice was paid; credit says no way', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const kept = async (paymentMode: string) => {
      const query = vi.fn(async (sql: string, _params?: unknown[]) => ({ rows: sql.includes('INSERT INTO orders') ? [{ id: 'ord-4', order_number: 'DFT-4' }] : [{ id: 'addr-1' }] }))
      mockWithTx.mockImplementation(async (fn: any) => fn({ query }))
      expect((await POST(makePostReq({ customerName: 'Jane', paymentMode, items: [] }))).status).toBe(200)
      const [sql, params] = query.mock.calls.find(c => c[0].includes('INSERT INTO orders'))!
      expect(sql).toMatch(/paid_via\s*\) VALUES/)
      return params!.at(-1)
    }
    expect([await kept('upi'), await kept('credit')]).toEqual(['upi', null])
  })

  it("names the address's country and stamps the store's currency, in India and in a German store", async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    const draft = async () => {
      const mockClient = {
        query: vi
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'addr-1' }] })
          .mockResolvedValueOnce({ rows: [{ id: 'ord-4', order_number: 'DFT-4' }] }),
      }
      mockWithTx.mockImplementation(async (fn: any) => fn(mockClient))
      expect((await POST(makePostReq({ customerName: 'Anna', items: [] }))).status).toBe(200)
      const [addrSql, addrParams] = mockClient.query.mock.calls[0]
      const [orderSql] = mockClient.query.mock.calls[1]
      expect(addrSql).toContain('country, country_code')
      expect(orderSql).toContain('public.store_currency()')
      return addrParams.slice(-2)
    }
    expect(await draft()).toEqual(['India', 'IN'])
    vi.mocked(getSiteControls).mockResolvedValueOnce({ region: { country: 'DE', isIndia: false, ...defaultsForCountry('DE') } } as any)
    expect(await draft()).toEqual(['Germany', 'DE'])
  })

  it('adds the sales tax of an American store to a new draft', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    vi.mocked(getSiteControls).mockResolvedValueOnce({ region: TAXED_US } as any)
    const query = taxReads(sql => (sql.includes('INSERT INTO') ? { rows: [{ id: 'new-1' }] } : undefined))
    mockWithTx.mockImplementation(async (fn: any) => fn({ query }))
    await POST(makePostReq({ customerName: 'Anna', items: [] }))
    expect(taxedTotal(query, 'orders')).toEqual({ id: 'new-1', total: 107.25 })
  })

  it('returns 500 on POST withTransaction error', async () => {
    mockAuth.mockResolvedValue(admin)
    mockHasScope.mockReturnValue(true)
    mockWithTx.mockRejectedValue(new Error('DB write failed'))
    const res = await POST(makePostReq({ customerName: 'John', items: [] }))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('DB write failed')
  })
})
