import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('../../src/lib/reply-context', () => ({ invoiceReply: async () => null, recordEmailSend: async () => {} }))
vi.mock('@/lib/catalog/digital-guard', () => ({ findDigitalProductIds: vi.fn(async () => []) }))
vi.mock('@/lib/shared/customer-links', () => ({
  documentUrl: vi.fn(async (app: string, token: string) => `https://${app}-acme.jeffistores.in/${token}`),
  orderUrlById: vi.fn(async (id: string) => `https://acme.jeffistores.in/account/orders/${id}`),
  invoiceUrlForOrder: vi.fn(async () => 'https://invoice-acme.jeffistores.in/TOKEN'),
}))
vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: async () => ({ gstEnabled: true, inventoryValidationEnabled: true }),
  getBusinessValues: async () => ({ businessStateCode: '33' }),
}))
vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  query: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/catalog/gst', () => ({
  isInterState: vi.fn(),
  generateInvoiceNumber: vi.fn(),
  getNextInvoiceSequence: vi.fn(),
  getFinancialYear: vi.fn(),
  round2: (n: number) => Math.round(n * 100) / 100,
}))

vi.mock('@/lib/orders/inventory', () => ({
  logStockMovement: vi.fn(),
}))

vi.mock('@/lib/orders/inventory-deduct', async () => ({
  ...(await vi.importActual<any>('@/lib/orders/inventory-deduct')),
  deductOrderStock: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/lib/email', () => ({
  sendInvoiceFinalizedEmail: vi.fn(),
}))

vi.mock('@/lib/shared/email-business', () => ({
  sendBusinessInvoiceGeneratedEmail: vi.fn(),
}))

vi.mock('@/lib/catalog/pricing', () => ({
  lineItemExGst: vi.fn(),
}))

vi.mock('@/lib/payments/razorpay', () => ({
  getRazorpayInstance: vi.fn().mockReturnValue({
    qrCode: {
      create: vi.fn().mockResolvedValue({
        id: 'qr_test_123',
        image_url: 'https://rzp.io/qr/test.png',
      }),
    },
  }),
}))

vi.mock('sharp', () => {
  const sharp = vi.fn().mockReturnValue({
    metadata: vi.fn().mockResolvedValue({ width: 674, height: 1644 }),
    extract: vi.fn().mockReturnThis(),
    resize: vi.fn().mockReturnThis(),
    png: vi.fn().mockReturnThis(),
    toBuffer: vi.fn().mockResolvedValue(Buffer.from('fake-png-data')),
  })
  return { default: sharp }
})

// ---------------------------------------------------------------------------
// Import handler AFTER mocks
// ---------------------------------------------------------------------------

import { POST } from '@/app/api/(admin)/admin/quotations/[id]/convert-to-invoice/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany, query, withTransaction } from '@/lib/shared/db'
import { sendInvoiceFinalizedEmail } from '@/lib/email'
import { sendBusinessInvoiceGeneratedEmail } from '@/lib/shared/email-business'
import { isInterState, generateInvoiceNumber, getNextInvoiceSequence, getFinancialYear } from '@/lib/catalog/gst'
import { lineItemExGst } from '@/lib/catalog/pricing'
import { logStockMovement } from '@/lib/orders/inventory'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN = { adminId: 'admin-1', id: 'admin-1', role: 'super_admin', scopes: ['quotations'] }
const QUOT_ID = '660e8400-e29b-41d4-a716-446655440002'

function postReq(body: unknown = {}) {
  return new NextRequest(
    new Request(`http://localhost/api/admin/quotations/${QUOT_ID}/convert-to-invoice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}

const FINAL_QUOTATION = {
  id: QUOT_ID,
  status: 'final',
  converted_order_id: null,
  buyer_same: true,
  consignee_name: 'Acme Corp',
  consignee_phone: '9123456780',
  consignee_email: 'acme@example.com',
  consignee_addr1: '42 Main Rd',
  consignee_addr2: null,
  consignee_city: 'Chennai',
  consignee_state: 'Tamil Nadu',
  consignee_pincode: '600001',
  consignee_gstin: null,
  buyer_name: null,
  buyer_phone: null,
  buyer_email: null,
  buyer_state: null,
  buyer_gstin: null,
  quote_number: 'QT/24-25/APR/1',
  notes: null,
  from_rfq: false,
}

const QUOT_ITEMS = [
  {
    id: 'qi-1',
    product_id: '111e4567-e89b-12d3-a456-426614174001',
    variant_id: null,
    sub_variant_id: null,
    description: 'Widget A',
    quantity: '2',
    rate: '100',
    discount_pct: '0',
    gst_rate: '18',
    hsn_code: '8471',
    buy_unit: null,
    unit: 'PCS',
    sold_unit_factor: null,
  },
]

// Answers by SQL shape (not call order); stock reads go to the most specific grain table.
function makeTransactionClient(stockLevel = 100) {
  return {
    query: vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO addresses')) return { rows: [{ id: 'addr-uuid-1' }] }
      if (sql.includes('FROM product_units')) return { rows: [] }
      if (/SELECT inventory_quantity FROM \w+ WHERE id = \$1 FOR UPDATE/.test(sql))
        return { rows: [{ inventory_quantity: String(stockLevel) }] }
      if (sql.includes('INSERT INTO orders')) return { rows: [{ id: 'order-uuid-1', order_number: 'OFF-123' }] }
      if (sql.includes('invoice_prefix')) return { rows: [{ value: 'JS' }] }
      if (sql.includes('INSERT INTO order_items')) return { rows: [{ id: 'oi-1' }] }
      return { rows: [] }
    }),
    release: vi.fn(),
  }
}

const stockTables = (client: any): string[] =>
  client.query.mock.calls
    .map((c: any[]) => /SELECT inventory_quantity FROM (\w+)/.exec(String(c[0]))?.[1])
    .filter(Boolean)

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/admin/quotations/[id]/convert-to-invoice stock checks and numbering', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeTransactionClient()))
    vi.mocked(isInterState).mockReturnValue(false)
    vi.mocked(generateInvoiceNumber).mockReturnValue('JS/24-25/APR/1')
    vi.mocked(getNextInvoiceSequence).mockResolvedValue(1 as any)
    vi.mocked(getFinancialYear).mockReturnValue('24-25')
    vi.mocked(lineItemExGst).mockReturnValue(169.49)
    vi.mocked(logStockMovement).mockResolvedValue(undefined)
    vi.mocked(sendInvoiceFinalizedEmail).mockResolvedValue(undefined as any)
    vi.mocked(sendBusinessInvoiceGeneratedEmail).mockResolvedValue(undefined as any)
    vi.mocked(queryOne)
      .mockResolvedValueOnce(FINAL_QUOTATION as any)
      .mockResolvedValueOnce(null as any)
    vi.mocked(queryMany).mockResolvedValue(QUOT_ITEMS as any)
    vi.mocked(query).mockResolvedValue({ rows: [] } as any)
  })

  // --- Variant / sub-variant stock paths ---

  it('checks variant stock when item has variant_id', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      {
        ...QUOT_ITEMS[0],
        variant_id: '222e4567-e89b-12d3-a456-426614174002',
      },
    ] as any)

    const client = makeTransactionClient(50)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))

    const res = await POST(postReq(), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(res.status).toBe(200)
    expect(stockTables(client)).toEqual(['product_variants'])
  })

  it('checks sub-variant stock when item has sub_variant_id', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      {
        ...QUOT_ITEMS[0],
        variant_id: '222e4567-e89b-12d3-a456-426614174002',
        sub_variant_id: '333e4567-e89b-12d3-a456-426614174003',
      },
    ] as any)

    const client = makeTransactionClient(200)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))

    const res = await POST(postReq({ paymentMode: 'cash' }), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(res.status).toBe(200)
    expect(stockTables(client)).toEqual(['product_sub_variants'])
  })

  it('skips stock check for items without product_id', async () => {
    vi.mocked(queryMany).mockResolvedValue([
      {
        ...QUOT_ITEMS[0],
        product_id: null,
        variant_id: null,
      },
    ] as any)

    const client = makeTransactionClient(0)
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))

    const res = await POST(postReq({ paymentMode: 'cash' }), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(res.status).toBe(200)
    expect((await res.json()).savedAsDraft).toBe(false)
    expect(stockTables(client)).toEqual([])
  })

  // --- from_rfq prefix ---

  it('uses BUS- prefix for order_number when quotation is from_rfq', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ ...FINAL_QUOTATION, from_rfq: true } as any)
      .mockResolvedValueOnce(null as any)

    let capturedOrderNumber = ''
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => {
      const client = {
        query: vi.fn().mockImplementation((sql: string, params: any[]) => {
          if (sql.includes('INSERT INTO addresses')) return Promise.resolve({ rows: [{ id: 'addr-uuid-1' }] })
          if (sql.includes('inventory_quantity FROM products'))
            return Promise.resolve({ rows: [{ inventory_quantity: 100 }] })
          if (sql.includes('INSERT INTO orders')) {
            capturedOrderNumber = params[0] as string
            return Promise.resolve({ rows: [{ id: 'order-uuid-rfq', order_number: capturedOrderNumber }] })
          }
          if (sql.includes('site_settings')) return Promise.resolve({ rows: [{ value: 'JS' }] })
          if (sql.includes('UPDATE orders SET invoice')) return Promise.resolve({ rows: [] })
          if (sql.includes('INSERT INTO invoices')) return Promise.resolve({ rows: [] })
          if (sql.includes('INSERT INTO order_items')) return Promise.resolve({ rows: [{ id: 'oi-1' }] })
          if (sql.includes('FOR UPDATE')) return Promise.resolve({ rows: [{ inventory_quantity: '100' }] })
          if (sql.includes('UPDATE') && sql.includes('products')) return Promise.resolve({ rows: [] })
          if (sql.includes('UPDATE quotations')) return Promise.resolve({ rows: [] })
          return Promise.resolve({ rows: [{ seq: 1, value: 'JS' }] })
        }),
        release: vi.fn(),
      }
      return fn(client)
    })

    await POST(postReq({ paymentMode: 'cash' }), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(capturedOrderNumber).toMatch(/^BUS-/)
  })

  // --- IGST path ---

  it('sets IGST flag for inter-state buyer with GSTIN', async () => {
    vi.mocked(isInterState).mockReturnValue(true)
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        ...FINAL_QUOTATION,
        consignee_gstin: '27AABCU9603R1ZM',
        consignee_state: 'Maharashtra',
      } as any)
      .mockResolvedValueOnce(null as any)

    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(makeTransactionClient()))
    const res = await POST(postReq({ paymentMode: 'cash' }), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(res.status).toBe(200)
  })

  // The quotation, and what the conversion wrote for it.
  const convert = async (q: Record<string, unknown>) => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne).mockResolvedValueOnce({ ...FINAL_QUOTATION, ...q } as any).mockResolvedValueOnce(null as any)
    const client = makeTransactionClient()
    vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
    const res = await POST(postReq({ paymentMode: 'cash' }), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(res.status).toBe(200)
    const calls = client.query.mock.calls as any[][]
    return {
      order: calls.find(c => String(c[0]).includes('INSERT INTO orders'))![1],
      billing: calls.find(c => String(c[0]).includes('WITH made AS'))?.[1],
    }
  }
  const BUYER = {
    buyer_same: false, buyer_name: 'Bengaluru Traders', buyer_phone: '9000000002', buyer_email: 'accounts@traders.test',
    buyer_addr1: '1 MG Road', buyer_addr2: 'Floor 2', buyer_city: 'Bengaluru', buyer_state: 'Karnataka', buyer_pincode: '560001',
  }

  it("splits GST by the buyer's state without a GSTIN too", async () => {
    const { order } = await convert({ consignee_gstin: null, consignee_state: 'Maharashtra' })
    expect(order[9]).toBe(true)
  })

  it("bills a separate buyer at its own address, taxed in its GSTIN's state", async () => {
    const { order, billing } = await convert({ ...BUYER, buyer_gstin: '29AAAPS1234S1ZH' })
    expect(order.slice(5, 10)).toEqual(['Bengaluru Traders', '9000000002', 'accounts@traders.test', '29AAAPS1234S1ZH', true])
    expect(billing).toEqual(['Bengaluru Traders', '9000000002', '1 MG Road', 'Floor 2', 'Bengaluru', 'Karnataka', '560001', 'order-uuid-1', null, null])
  })

  it('taxes a separate buyer without a GSTIN where the goods go, not in its own state', async () => {
    const { order, billing } = await convert(BUYER)
    expect(order[9]).toBe(false)
    expect(billing?.[4]).toBe('Bengaluru')
  })

  it('keeps one address for a buyer who is the consignee', async () => {
    expect((await convert({ ...BUYER, buyer_same: true })).billing).toBeUndefined()
  })

  // --- Error handling ---

  it('returns 500 on transaction error', async () => {
    vi.mocked(withTransaction).mockRejectedValue(new Error('TX failed'))
    const res = await POST(postReq(), { params: Promise.resolve({ id: QUOT_ID }) })
    expect(res.status).toBe(500)
    const json = await res.json()
    expect(json.error).toBe('TX failed')
  })
})
