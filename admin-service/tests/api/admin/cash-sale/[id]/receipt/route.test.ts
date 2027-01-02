import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

vi.mock('@/lib/auth/scopes', () => ({
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
}))

vi.mock('@/lib/documents/receipt-pdf', () => ({
  generateReceiptPDF: vi.fn(),
}))

vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: vi.fn(async () => 'en') }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({
  ...(await importOriginal<object>()),
  getStoreRegion: vi.fn(),
}))
vi.mock('@/lib/documents/item-names', async importOriginal => ({
  ...(await importOriginal<object>()),
  nameTranslations: vi.fn(async () => new Map()),
}))

// ── Imports (after mocks) ─────────────────────────────────────────────────────

import { GET } from '@admin/app/api/(admin)/admin/cash-sale/[id]/receipt/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { generateReceiptPDF } from '@/lib/documents/receipt-pdf'
import { recipientLocale } from '@/lib/messaging/recipient-locale'
import { nameTranslations } from '@/lib/documents/item-names'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@jeffi/i18n'

const mockAuth = vi.mocked(authenticateAdmin)
const mockHasScope = vi.mocked(hasScope)
const mockQueryOne = vi.mocked(queryOne)
const mockQueryMany = vi.mocked(queryMany)
const mockGeneratePDF = vi.mocked(generateReceiptPDF)

// ── Helpers ───────────────────────────────────────────────────────────────────

const adminPayload = {
  adminId: 'admin-1',
  username: 'testadmin',
  role: 'admin',
  scopes: ['invoices'],
}

const SALE_ID = 'sale-uuid-1'

function makeRequest(id: string) {
  return new NextRequest(`http://localhost/api/admin/cash-sale/${id}/receipt`, {
    method: 'GET',
    headers: { cookie: 'admin_sid=valid-token' },
  })
}

const sampleSale = {
  id: SALE_ID,
  invoice_number: 'INV-2026-001',
  sale_number: 'SALE-001',
  invoice_date: '2026-06-18',
  payment_mode: 'cash',
  customer_name: 'Walk-in Customer',
  notes: '',
  taxable_amount: '847.46',
  cgst_amount: '76.27',
  sgst_amount: '76.27',
  igst_amount: '0',
  is_igst: false,
  total_amount: '1000.00',
}

const sampleItems = [
  {
    product_name: 'Widget A',
    variant_name: 'Red',
    quantity: '2',
    unit_price: '423.73',
    total_price: '847.46',
    taxable_amount: '847.46',
    cgst_amount: '76.27',
    sgst_amount: '76.27',
    igst_amount: '0',
    gst_rate: '18',
  },
]

const sampleSettings = [
  { key: 'business_gstin', value: '29ABCDE1234F1Z5' },
  { key: 'business_legal_name', value: 'Test Store Pvt Ltd' },
  { key: 'business_trade_name', value: 'Test Store' },
  { key: 'business_address', value: '123 Main St, Bangalore' },
  { key: 'business_phone', value: '9876543210' },
]

const fakePdfBuffer = Buffer.from('fake-receipt-pdf')

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('GET /api/admin/cash-sale/[id]/receipt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
  })

  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(401)
    const body = await res.json()
    expect(body.error).toMatch(/unauthorized/i)
  })

  it('returns 403 when invoices scope is missing', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(false)
    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/insufficient/i)
  })

  it('returns 404 when sale not found', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(null)
    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toMatch(/sale not found/i)
  })

  it('generates receipt PDF and returns it', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleSale)
    mockQueryMany
      .mockResolvedValueOnce(sampleItems as any) // sale items
      .mockResolvedValueOnce(sampleSettings as any) // settings
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)

    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toMatch(/Receipt_INV-2026-001_/)
  })

  it('calls generateReceiptPDF with correct business settings', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleSale)
    mockQueryMany.mockResolvedValueOnce(sampleItems as any).mockResolvedValueOnce(sampleSettings as any)
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)

    await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })

    expect(mockGeneratePDF).toHaveBeenCalledWith(
      expect.objectContaining({ invoice_number: 'INV-2026-001' }),
      expect.any(Array),
      expect.objectContaining({ gstin: '29ABCDE1234F1Z5', legalName: 'Test Store Pvt Ltd' })
    )
  })

  it('goes in the buyer\'s language, keeping each name sold under with its translation below', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...sampleSale, customer_phone: '9876500000' })
    mockQueryMany.mockResolvedValueOnce(sampleItems as any).mockResolvedValueOnce(sampleSettings as any)
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)
    vi.mocked(recipientLocale).mockResolvedValueOnce('hi')
    vi.mocked(nameTranslations).mockResolvedValueOnce(new Map([['Widget A', 'विजेट ए']]))

    await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })

    expect(recipientLocale).toHaveBeenCalledWith({ phone: '9876500000' })
    expect(nameTranslations).toHaveBeenCalledWith(['Widget A'], 'hi')
    const [order, items] = mockGeneratePDF.mock.calls[0]
    expect(order.locale).toBe('hi')
    expect(items[0].product_name).toBe('Widget A — Red\nविजेट ए')
  })

  it('names the option of a line once, as the name saved from the form holds it', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleSale)
    mockQueryMany.mockResolvedValueOnce([{ ...sampleItems[0], product_name: 'Widget A — Red' }] as any).mockResolvedValueOnce(sampleSettings as any)
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)

    await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(mockGeneratePDF.mock.calls[0][1][0].product_name).toBe('Widget A — Red')
  })

  const zeroRated = async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryMany.mockResolvedValueOnce([{ ...sampleItems[0], gst_rate: 0 }] as any).mockResolvedValueOnce([] as any)
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)
    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(200)
    return mockGeneratePDF.mock.calls[0]
  }

  it('keeps a line saved at 0% at 0% in an Indian store', async () => {
    mockQueryOne.mockResolvedValue({ ...sampleSale, currency: 'INR' })
    const [order, items, business] = await zeroRated()
    expect(items[0].gst_rate).toBe(0)
    expect(order.currency).toBe('INR')
    expect(business.region).toBe(INDIA_REGION)
  })

  it("prints a German store's receipt under its own region and in its sale's currency", async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') } as StoreRegion)
    mockQueryOne.mockResolvedValue({ ...sampleSale, currency: 'EUR', taxable_amount: '0', cgst_amount: '0', sgst_amount: '0' })
    const [order, items, business] = await zeroRated()
    expect(order.currency).toBe('EUR')
    expect(business.region).toMatchObject({ country: 'DE', currency: 'EUR', taxRegime: 'none' })
    expect(items[0].gst_rate).toBe(0)
  })

  it('uses sale_number as filename fallback when invoice_number is null', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue({ ...sampleSale, invoice_number: null })
    mockQueryMany.mockResolvedValueOnce([]).mockResolvedValueOnce([])
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)

    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toMatch(/Receipt_SALE-001_/)
  })

  it('handles empty settings gracefully with empty strings', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockResolvedValue(sampleSale)
    mockQueryMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]) // no settings rows
    mockGeneratePDF.mockResolvedValue(fakePdfBuffer as any)

    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(200)
    expect(mockGeneratePDF).toHaveBeenCalledWith(
      expect.any(Object),
      [],
      expect.objectContaining({ gstin: '', legalName: '' })
    )
  })

  it('returns 500 on unexpected error', async () => {
    mockAuth.mockResolvedValue(adminPayload)
    mockHasScope.mockReturnValue(true)
    mockQueryOne.mockRejectedValue(new Error('DB failure'))
    const res = await GET(makeRequest(SALE_ID), { params: Promise.resolve({ id: SALE_ID }) })
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('DB failure')
  })
})
