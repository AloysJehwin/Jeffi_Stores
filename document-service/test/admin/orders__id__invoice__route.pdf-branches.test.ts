import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAnyUser: vi.fn(),
  authenticateAdmin: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  query: vi.fn(),
}))
vi.mock('@/lib/documents/invoice-pdf', () => ({
  generateInvoicePDF: vi.fn().mockResolvedValue(Buffer.from('pdf-data-invoice')),
}))
vi.mock('@/lib/documents/receipt-pdf', () => ({
  generateReceiptPDF: vi.fn().mockResolvedValue(Buffer.from('pdf-data-receipt')),
}))
vi.mock('@/lib/shared/s3', () => ({
  uploadInvoicePDF: vi.fn().mockResolvedValue('https://s3.example.com/uploaded.pdf'),
  presignStoredUrl: vi.fn(async (u: string) => u),
}))
vi.mock('@/lib/catalog/gst', () => ({
  getFinancialYear: vi.fn().mockReturnValue('2024-25'),
  round2: (n: number) => Math.round(n * 100) / 100,
}))
vi.mock('@/lib/documents/invoice', () => ({
  generateOrderInvoice: vi.fn().mockResolvedValue(Buffer.from('invoice-data')),
}))

import { GET, POST } from '@/app/api/(public)/orders/[id]/invoice/route'
import * as jwt from '@/lib/auth/jwt'
import * as db from '@/lib/shared/db'
import * as invoicePdf from '@/lib/documents/invoice-pdf'
import * as receiptPdf from '@/lib/documents/receipt-pdf'
import * as s3 from '@/lib/shared/s3'

const USER = { userId: 'user-1', isBusiness: false }
const ADMIN = { adminId: 'admin-1', username: 'root', role: 'super_admin', scopes: ['orders:read', 'orders:write'] }
const PARAMS = { params: Promise.resolve({ id: 'order-1' }) }

const BASE: any = {
  id: 'order-1',
  order_number: 'ORD-1',
  invoice_number: 'INV-1',
  invoice_date: '2024-01-01',
  created_at: '2024-01-01T00:00:00Z',
  status: 'confirmed',
  payment_status: 'paid',
  source: 'web',
  user_id: 'user-1',
  customer_name: 'Buyer',
  customer_phone: '9999999999',
  subtotal: '500',
  tax_amount: '50',
  total_amount: '550',
  discount_amount: '0',
  shipping_amount: '0',
  taxable_amount: '450',
  cgst_amount: '25',
  sgst_amount: '25',
  igst_amount: '0',
  is_igst: false,
  full_name: 'Buyer',
  address_line1: '1 Road',
  address_line2: null,
  city: 'Mumbai',
  state: 'MH',
  postal_code: '400001',
  address_phone: '9999999999',
  billing_address_id: null,
  shipping_address_id: 'addr-1',
  buyer_gstin: null,
  tracking_number: null,
  shipped_at: null,
  shipping_method: null,
  payment_mode: null,
  notes: null,
}

function makeReq(method = 'GET') {
  return new Request('http://localhost/api/orders/order-1/invoice', { method })
}

describe('GET /api/orders/[id]/invoice — extra branch coverage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.queryMany).mockResolvedValue([])
  })

  it('returns voided PDF with -RETURNED suffix for returned status', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, status: 'returned' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition') || '').toMatch(/-RETURNED/i)
    // Voided orders should NOT get uploaded to S3
    expect(s3.uploadInvoicePDF).not.toHaveBeenCalled()
  })

  it("draws a business order's invoice again with its discount, and its IRN only while that is registered", async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const drawn = async (order: object) => {
      vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE, ...order }).mockResolvedValueOnce(null)
      expect((await GET(makeReq() as any, PARAMS)).status).toBe(200)
      return vi.mocked(invoicePdf.generateInvoicePDF).mock.lastCall![0]
    }
    const irn = { irn: 'IRN1', irn_ack_no: '12', signed_qr: 'QR' }
    expect(await drawn({ business_discount_amount: '50.00', ...irn, irn_status: 'generated' })).toMatchObject({ business_discount_amount: 50, irn: 'IRN1', signed_qr_code: 'QR' })
    expect(await drawn({ ...irn, irn_status: 'cancelled' })).not.toHaveProperty('irn')
  })

  it('prints a billing address of its own when it says something else than the delivery address', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...BASE,
        billing_address: { full_name: 'Billing', address_line1: '2 Bill Rd', city: 'Delhi', state: 'DL', postal_code: '110001', phone: '9111111111' },
      })
      .mockResolvedValueOnce(null) // no cached pdf
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(invoicePdf.generateInvoicePDF).toHaveBeenCalled()
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    // billingAddress is the 5th positional arg
    expect(args[4]).toBeDefined()
    expect((args[4] as any).full_name).toBe('Billing')
  })

  it('prints no billing address when it is the delivery address again, whatever the links say', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...BASE,
        billing_address_id: 'addr-2',
        billing_address: { full_name: BASE.full_name, address_line1: BASE.address_line1, address_line2: BASE.address_line2, city: BASE.city, state: BASE.state, postal_code: BASE.postal_code, phone: BASE.address_phone },
      })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    // billingAddress should be undefined (not supplied)
    expect(args[4]).toBeUndefined()
  })

  it('draws an order without any billing address', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, billing_address_id: 'addr-2', billing_address: null })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
  })

  it('uploads and caches PDF for non-voided web order', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce(BASE).mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(s3.uploadInvoicePDF).toHaveBeenCalled()
    expect(db.query).toHaveBeenCalledWith(expect.stringMatching(/UPDATE invoices/i), expect.any(Array))
  })

  it('does not cache PDF for cash_sale even when not voided', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, source: 'cash_sale', payment_mode: 'Cash' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(receiptPdf.generateReceiptPDF).toHaveBeenCalled()
    expect(s3.uploadInvoicePDF).not.toHaveBeenCalled()
  })

  it('regenerates PDF for cancelled order even when pdf_url is cached', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, status: 'cancelled' })
      .mockResolvedValueOnce({ pdf_url: 'https://cached.example.com/foo.pdf' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])

    const res = await GET(makeReq() as any, PARAMS)
    // Should NOT redirect (307) because voided; should generate fresh PDF
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(invoicePdf.generateInvoicePDF).toHaveBeenCalled()
  })

  it('replaces slashes in invoice_number for safe filename', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, invoice_number: 'JEF/2024-25/001' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const cd = res.headers.get('Content-Disposition') || ''
    expect(cd).toMatch(/JEF-2024-25-001/)
    expect(cd).not.toMatch(/JEF\/2024-25/)
  })

  it('maps order items to invoice items and passes them to the PDF generator', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce(BASE).mockResolvedValueOnce(null)
    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([
        {
          product_name: 'Item A',
          hsn_code: '84',
          gst_rate: '18',
          quantity: '2',
          unit_price: '100',
          total_price: '200',
          discount_amount: '10',
          mrp: '250',
          sold_unit_factor: '1',
          taxable_amount: '169',
          cgst_amount: '15',
          sgst_amount: '15',
          igst_amount: '0',
          buy_mode: 'unit',
          buy_unit: null,
        },
      ])
      .mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    const items = args[1] as any[]
    expect(items).toHaveLength(1)
    expect(items[0].product_name).toBe('Item A')
    expect(items[0].mrp).toBe(250)
    expect(items[0].sold_unit_factor).toBe(1)
  })

  it('uses customer_phone when address phone missing', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, address_phone: null })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    const buyer = args[3] as any
    expect(buyer.phone).toBe(BASE.customer_phone)
  })

  it('shows Online Payment when paid, empty string otherwise', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, payment_status: 'unpaid' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)

    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    const invoiceOrder = args[0] as any
    expect(invoiceOrder.payment_mode).toBe('')
  })

  it("names a cash-on-delivery, bank transfer, credit or counter order's payment; a shop order paid online keeps Online Payment", async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const terms = async (row: object) => {
      vi.mocked(invoicePdf.generateInvoicePDF).mockClear()
      vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE, ...row }).mockResolvedValueOnce(null)
      vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
      expect((await GET(makeReq() as any, PARAMS)).status).toBe(200)
      const order = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0][0] as any
      return [order.payment_terms_key, order.payment_mode]
    }
    expect(await terms({ source: 'online', payment_mode: 'cod', payment_status: 'pending' })).toEqual(['tally.paymentMode.cod', ''])
    expect(await terms({ source: 'online', payment_mode: 'bank_transfer' })).toEqual(['tally.paymentMode.bankTransfer', ''])
    expect(await terms({ source: 'offline', payment_mode: 'credit', payment_status: 'unpaid' })).toEqual(['tally.paymentMode.credit', ''])
    expect(await terms({ source: 'offline', payment_mode: 'cash' })).toEqual(['receipt.cash', ''])
    // An order paid online never sets the mode: the column's 'cash' stays Online Payment, as does the gateway's own.
    expect(await terms({ source: 'online', payment_mode: 'cash' })).toEqual([undefined, 'Online Payment'])
    expect(await terms({ source: 'online', payment_mode: 'razorpay' })).toEqual([undefined, 'Online Payment'])
  })
})

describe('GET /api/orders/[id]/invoice — auth branches', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(db.queryMany).mockResolvedValue([])
  })

  it('returns 401 when both user and admin auth are null', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns 403 when authenticated user does not own the order', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue({ userId: 'other-user' } as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE, user_id: 'user-1' })
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(403)
  })

  it('returns 404 when order has no invoice number', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE, invoice_number: null })
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('returns 404 when order not found', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('redirects when non-voided pdf_url is cached', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce(BASE)
      .mockResolvedValueOnce({ pdf_url: 'https://cached.s3.example.com/inv.pdf' })
    const res = await GET(makeReq() as any, PARAMS)
    // NextResponse.redirect produces a 307/308
    expect([307, 308]).toContain(res.status)
  })

  it('handles invoice_date fallback to created_at', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, invoice_date: null })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    expect((args[0] as any).invoice_date).toBe(BASE.created_at)
  })

  it('builds destination from city+state when both present', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, city: 'Delhi', state: 'DL' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    expect((args[0] as any).destination).toBe('Delhi, DL')
  })

  it('builds destination with only city when state is null', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, city: 'Mumbai', state: null })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    expect((args[0] as any).destination).toBe('Mumbai')
  })

  it('maps item with null mrp and null sold_unit_factor correctly', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne).mockResolvedValueOnce(BASE).mockResolvedValueOnce(null)
    vi.mocked(db.queryMany)
      .mockResolvedValueOnce([
        {
          product_name: 'Bolt',
          hsn_code: null,
          gst_rate: null,
          quantity: 1,
          unit_price: '100',
          total_price: '100',
          discount_amount: null,
          mrp: null,
          sold_unit_factor: null,
          taxable_amount: null,
          cgst_amount: null,
          sgst_amount: null,
          igst_amount: null,
          buy_mode: null,
          buy_unit: null,
        },
      ])
      .mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    const items = args[1] as any[]
    expect(items[0].mrp).toBeNull()
    expect(items[0].sold_unit_factor).toBeNull()
    expect(items[0].buy_mode).toBe('unit')
    expect(items[0].hsn_code).toBeNull()
  })

  it('uses customer_name fallback when full_name is null for buyerAddress', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, full_name: null })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    expect((args[3] as any).full_name).toBe(BASE.customer_name)
  })

  it('sets address_line2 to null when field is undefined', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    // address_line2 is omitted entirely (undefined) rather than null
    const orderNoLine2 = { ...BASE }
    delete (orderNoLine2 as any).address_line2
    vi.mocked(db.queryOne).mockResolvedValueOnce(orderNoLine2).mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    expect((args[3] as any).address_line2).toBeNull()
  })

  it('builds empty destination when both city and state are null', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, city: null, state: null })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    const args = vi.mocked(invoicePdf.generateInvoicePDF).mock.calls[0]
    expect((args[0] as any).destination).toBe('')
  })

  it('admin auth allows access to any order', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, user_id: 'someone-else' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    vi.mocked(db.query).mockResolvedValue({ rows: [] } as any)
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
  })

  it('returns CANCELLED suffix for cancelled voided order', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ ...BASE, status: 'cancelled' })
      .mockResolvedValueOnce(null)
    vi.mocked(db.queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([])
    const res = await GET(makeReq() as any, PARAMS)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition') || '').toMatch(/-CANCELLED/i)
  })
})
