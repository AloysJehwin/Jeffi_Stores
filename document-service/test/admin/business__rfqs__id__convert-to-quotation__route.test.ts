import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/auth/jwt', () => ({
  requireAdminScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  query: vi.fn(),
}))

vi.mock('@/lib/catalog/pricing', () => ({
  stackDiscounts: vi.fn(),
  applyDiscount: vi.fn(),
  lineItemExGst: vi.fn(),
}))

// A store in Tamil Nadu.
vi.mock('../../src/lib/site-controls', async importOriginal => ({
  ...(await importOriginal<typeof import('../../src/lib/site-controls')>()),
  getBusinessValues: vi.fn(async () => ({ businessStateCode: '33' })),
}))

// India unless a test names another store.
vi.mock('../../src/lib/store-region', async importOriginal => {
  const real = await importOriginal<typeof import('../../src/lib/store-region')>()
  return { ...real, getStoreRegion: vi.fn(async () => INDIA_REGION) }
})

// ---------------------------------------------------------------------------
// Import handler AFTER mocks
// ---------------------------------------------------------------------------

import { POST } from '@/app/api/(admin)/admin/business/rfqs/[id]/convert-to-quotation/route'
import { INDIA_REGION, defaultsForCountry } from '@jeffi/i18n'
import { getStoreRegion } from '../../src/lib/store-region'
import { TAXED_US, taxReads, taxedTotal } from './_taxed'
import { requireAdminScope } from '@/lib/auth/jwt'
import { queryOne, queryMany, query } from '@/lib/shared/db'
import { stackDiscounts, applyDiscount, lineItemExGst } from '@/lib/catalog/pricing'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const ADMIN = { adminId: 'admin-1', id: 'admin-1', username: 'admin', role: 'super_admin', scopes: ['business_rfqs'] }
const RFQ_ID = '770e8400-e29b-41d4-a716-446655440003'

function postReq(body: unknown = {}) {
  return new NextRequest(
    new Request(`http://localhost/api/admin/business/rfqs/${RFQ_ID}/convert-to-quotation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  )
}

const BASE_RFQ = {
  id: RFQ_ID,
  rfq_number: 'RFQ/24-25/APR/1',
  user_id: 'user-uuid-1',
  status: 'pending',
  converted_quotation_id: null,
  first_name: 'John',
  last_name: 'Doe',
  email: 'john@acme.com',
  phone: '9876543210',
  company_name: 'Acme Corp',
  gst_number: '33AABCU9603R1ZP',
  business_address: '42 Main Rd, Chennai, Tamil Nadu, 600001',
  notes: null,
}

const RFQ_ITEMS = [
  {
    id: 'riq-1',
    rfq_id: RFQ_ID,
    product_id: '111e4567-e89b-12d3-a456-426614174001',
    variant_id: null,
    sub_variant_id: null,
    description: 'Widget A',
    quantity: '2',
    unit: 'Nos',
    requested_price: '200',
    position: 0,
    product_name: 'Widget A',
    product_price: '169.49',
    product_mrp: '200',
    product_gst: '18',
    product_hsn: '8471',
    product_category_id: 'cat-uuid-1',
    product_discount_pct: '0',
    variant_name: null,
    variant_price: null,
    variant_mrp: null,
    variant_sku: null,
    variant_discount_pct: null,
    sub_variant_name: null,
    sv_price: null,
    sv_mrp: null,
    sv_sku: null,
    sv_discount_pct: null,
  },
]

const BUSINESS_DISCOUNTS: Array<{ category_id: string; discount_pct: string }> = [
  { category_id: 'cat-uuid-1', discount_pct: '10' },
]

const QUOTATION_ROW = {
  id: 'qt-uuid-1',
  quote_number: 'QT/24-25/APR/1',
  view_token: 'tok-abc123',
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('POST /api/admin/business/rfqs/[id]/convert-to-quotation', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(requireAdminScope).mockResolvedValue(ADMIN as any)
    // Re-setup lib mocks cleared by resetAllMocks
    vi.mocked(stackDiscounts).mockReturnValue(10)
    vi.mocked(applyDiscount).mockImplementation((price: number, pct: number) => price * (1 - pct / 100))
    vi.mocked(lineItemExGst).mockReturnValue(180)

    vi.mocked(queryOne)
      // rfq lookup
      .mockResolvedValueOnce(BASE_RFQ as any)
      // no counter offer
      .mockResolvedValueOnce(null as any)
      // max sequence
      .mockResolvedValueOnce({ max_seq: '0' } as any)
      // INSERT quotation RETURNING *
      .mockResolvedValueOnce(QUOTATION_ROW as any)

    vi.mocked(queryMany)
      // business discounts
      .mockResolvedValueOnce(BUSINESS_DISCOUNTS as any)
      // rfq items
      .mockResolvedValueOnce(RFQ_ITEMS as any)

    vi.mocked(query).mockResolvedValue({ rows: [] } as any)
  })

  // --- Auth ---

  it('returns 401/403 when requireAdminScope rejects', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }))
    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(401)
  })

  it('returns 403 when scope insufficient', async () => {
    vi.mocked(requireAdminScope).mockResolvedValue(
      NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
    )
    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(403)
  })

  // --- Guard conditions ---

  it('returns 404 when RFQ not found', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne).mockResolvedValue(null as any)
    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(404)
    const json = await res.json()
    expect(json.error).toBe('Not found')
  })

  it('returns 409 when RFQ already converted', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne).mockResolvedValueOnce({
      ...BASE_RFQ,
      converted_quotation_id: 'existing-qt',
    } as any)
    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(409)
    const json = await res.json()
    expect(json.error).toBe('Already converted')
  })

  it('returns 400 when RFQ has no items', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryMany).mockReset()
    vi.mocked(queryOne).mockResolvedValueOnce(BASE_RFQ as any)
    vi.mocked(queryMany)
      .mockResolvedValueOnce(BUSINESS_DISCOUNTS as any)
      .mockResolvedValueOnce([] as any) // empty items
    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(400)
    const json = await res.json()
    expect(json.error).toBe('RFQ has no items')
  })

  // --- Happy path ---

  it('creates quotation and returns quotationId and quoteNumber', async () => {
    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.quotationId).toBe('qt-uuid-1')
    expect(json.quoteNumber).toBe('QT/24-25/APR/1')
  })

  it('inserts quotation_items for each RFQ item', async () => {
    await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })

    const insertItemCalls = vi
      .mocked(query)
      .mock.calls.filter((args: any[]) => typeof args[0] === 'string' && args[0].includes('quotation_items'))
    expect(insertItemCalls.length).toBeGreaterThanOrEqual(1)
  })

  it('updates RFQ status to converted', async () => {
    await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })

    const updateCalls = vi
      .mocked(query)
      .mock.calls.filter((args: any[]) => typeof args[0] === 'string' && args[0].includes("status='converted'"))
    expect(updateCalls.length).toBeGreaterThanOrEqual(1)
  })

  // --- Negotiated price from counter offer ---

  it('uses negotiated price from counter_items when available', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce(BASE_RFQ as any)
      // counter offer with negotiated price
      .mockResolvedValueOnce({
        counter_items: JSON.stringify([{ rfq_item_id: 'riq-1', offered_price: 180 }]),
      } as any)
      .mockResolvedValueOnce({ max_seq: '2' } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })

  it('handles counter_items as already-parsed array', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce(BASE_RFQ as any)
      .mockResolvedValueOnce({
        counter_items: [{ rfq_item_id: 'riq-1', offered_price: 195 }],
      } as any)
      .mockResolvedValueOnce({ max_seq: null } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })

  it('tells the buyer nothing of the draft: finalising it sends the mail', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  // --- Address parsing edge cases ---

  it('handles null business_address gracefully', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ ...BASE_RFQ, business_address: null } as any)
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ max_seq: '0' } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })

  it("splits a German buyer's address the way their sign-up wrote it", async () => {
    const saved = async (rfq: object) => {
      vi.mocked(getStoreRegion).mockResolvedValue({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })
      vi.mocked(queryOne).mockReset()
      vi.mocked(queryOne)
        .mockResolvedValueOnce({ ...BASE_RFQ, ...rfq } as any)
        .mockResolvedValueOnce(null as any)
        .mockResolvedValueOnce({ max_seq: '0' } as any)
        .mockResolvedValueOnce(QUOTATION_ROW as any)
      expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
      const insert = vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))!
      // The customer reads the notes on the paper.
      expect((insert[1] as unknown[])[11]).toBe('Request RFQ/24-25/APR/1')
      return (insert[1] as unknown[]).slice(3, 8)
    }
    expect(await saved({ business_address: 'Musterstr. 1, 2. OG, 10115 Berlin, Germany' })).toEqual(['Musterstr. 1', '2. OG', 'Berlin', '', '10115'])
  })

  it.each(['Karnataka, 560001', 'Karnataka 560001', 'Karnataka - 560001'])('reads state and PIN from "…, %s"', async end => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ ...BASE_RFQ, business_address: `2 Test Street, Bengaluru, ${end}` } as any)
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ max_seq: '0' } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)
    expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
    const insert = vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))!
    expect((insert[1] as unknown[]).slice(3, 8)).toEqual(['2 Test Street', null, 'Bengaluru', 'Karnataka', '560001'])
  })

  it("quotes a business in another state IGST, the same tax, and one in the store's state CGST and SGST", async () => {
    const split = async (business_address: string) => {
      vi.mocked(queryOne).mockReset()
      vi.mocked(queryOne)
        .mockResolvedValueOnce({ ...BASE_RFQ, business_address } as any)
        .mockResolvedValueOnce(null as any)
        .mockResolvedValueOnce({ max_seq: '0' } as any)
        .mockResolvedValueOnce(QUOTATION_ROW as any)
      vi.mocked(queryMany).mockReset()
      vi.mocked(queryMany).mockResolvedValueOnce(BUSINESS_DISCOUNTS as any).mockResolvedValueOnce(RFQ_ITEMS as any)
      expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
      const params = vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))![1] as unknown[]
      return { cgst: params[13], sgst: params[14], total: params[15], igst: params[17] }
    }
    const home = await split('42 Main Rd, Chennai, Tamil Nadu, 600001')
    const away = await split('2 Test Street, Bengaluru, Karnataka, 560001')
    expect(Number(home.cgst)).toBeGreaterThan(0)
    expect([home.igst, away.cgst, away.sgst]).toEqual(['0.0000', '0.0000', '0.0000'])
    expect(Number(away.igst)).toBeCloseTo(Number(home.cgst) + Number(home.sgst), 4)
    expect(away.total).toBe(home.total)
  })

  it('adds the sales tax of an American store to the quotation', async () => {
    vi.mocked(getStoreRegion).mockResolvedValueOnce(TAXED_US)
    const reads = taxReads()
    vi.mocked(query).mockImplementation(reads as any)
    expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
    expect(taxedTotal(reads, 'quotations')).toEqual({ id: 'qt-uuid-1', total: 107.25 })
  })

  it('without a list price or a price asked for, quotes what the shop sells it at, less their own discount', async () => {
    const quoted = async (item: object) => {
      vi.mocked(query).mockClear()
      vi.mocked(lineItemExGst).mockImplementation((qty, rate, pct) => qty * rate * (1 - pct / 100))
      vi.mocked(queryOne).mockReset()
      vi.mocked(queryOne).mockResolvedValueOnce(BASE_RFQ as any).mockResolvedValueOnce(null as any).mockResolvedValueOnce({ max_seq: '0' } as any).mockResolvedValueOnce(QUOTATION_ROW as any)
      vi.mocked(queryMany).mockReset()
      vi.mocked(queryMany).mockResolvedValueOnce(BUSINESS_DISCOUNTS as any)
        .mockResolvedValueOnce([{ ...RFQ_ITEMS[0], requested_price: null, product_mrp: null, product_price: null, product_discount_pct: '20', ...item }] as any)
      expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
      const line = vi.mocked(query).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotation_items'))![1] as unknown[]
      return { rate: line[9], discount: line[10], pieces: line[15] ?? undefined, amount: Math.round(Number(line[11])) }
    }
    // 2 × 100 before tax, less 10%, with 18% GST; the product's own 20% is in its price already.
    expect(await quoted({ product_price: '100', product_incl: '118' })).toEqual({ rate: 100, discount: 10, amount: 180 })
    expect(await quoted({ product_incl: '118' })).toEqual({ rate: 100, discount: 10, amount: 180 })
    // A pack keeps the piece's price, as every quotation line does; a unit of weight its own.
    expect(await quoted({ product_price: '100', variant_price: '50', unit_factor: '10' })).toEqual({ rate: 50, discount: 10, pieces: 20, amount: 900 })
    expect(await quoted({ product_price: '100', unit_factor: '4', unit_dimension: 'weight' })).toEqual({ rate: 400, discount: 10, amount: 720 })
    // Nothing known yet: the quotation waits for its price.
    expect(await quoted({})).toEqual({ rate: 0, discount: 10, amount: 0 })
  })

  it('takes the GST out of a cheap MRP too, and leaves one kept before tax as it is', async () => {
    const quoted = async (item: object) => {
      vi.mocked(query).mockClear()
      vi.mocked(lineItemExGst).mockImplementation((qty, rate, pct) => qty * rate * (1 - pct / 100))
      vi.mocked(stackDiscounts).mockReturnValueOnce(0)
      vi.mocked(queryOne).mockReset()
      vi.mocked(queryOne).mockResolvedValueOnce(BASE_RFQ as any).mockResolvedValueOnce(null as any).mockResolvedValueOnce({ max_seq: '0' } as any).mockResolvedValueOnce(QUOTATION_ROW as any)
      vi.mocked(queryMany).mockReset()
      vi.mocked(queryMany).mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([{ ...RFQ_ITEMS[0], quantity: '100', requested_price: null, product_discount_pct: '0', product_gst: '18', ...item }] as any)
      expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
      return (vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))![1] as unknown[])[15]
    }
    // A hundred screws at their MRP of 5.00, 4.24 before tax: 500.00, not 590.00.
    const screw = { product_mrp: '5.00', product_price: '4.24', product_incl: '5.00' }
    expect(await quoted(screw)).toBe('500.0000')
    expect(await quoted({ ...screw, product_incl: null })).toBe('500.0000')
    // One box of a hundred.
    expect(await quoted({ ...screw, quantity: '1', unit_factor: '100' })).toBe('500.0000')
    // An MRP column that holds the price before tax: 100.00, and 118.00 in the shop.
    expect(await quoted({ quantity: '1', product_mrp: '100.00', product_price: '100.00', product_incl: '118.00' })).toBe('118.0000')
  })

  it("quotes a product with an MRP at the shop's price, whatever discount is stored beside it", async () => {
    vi.mocked(lineItemExGst).mockImplementation((qty, rate, pct) => qty * rate * (1 - pct / 100))
    vi.mocked(stackDiscounts).mockImplementation((a, b) => (1 - (1 - a / 100) * (1 - b / 100)) * 100)
    const total = async (discount: string, incl: string, exGst: string) => {
      vi.mocked(query).mockClear()
      vi.mocked(queryOne).mockReset()
      vi.mocked(queryOne).mockResolvedValueOnce(BASE_RFQ as any).mockResolvedValueOnce(null as any).mockResolvedValueOnce({ max_seq: '0' } as any).mockResolvedValueOnce(QUOTATION_ROW as any)
      vi.mocked(queryMany).mockReset()
      vi.mocked(queryMany).mockResolvedValueOnce([] as any)
        .mockResolvedValueOnce([{ ...RFQ_ITEMS[0], quantity: '1', requested_price: null, product_gst: '18', product_mrp: '236.00', product_discount_pct: discount, product_incl: incl, product_price: exGst }] as any)
      expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
      return (vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))![1] as unknown[])[15]
    }
    expect(await total('50.00', '118.00', '100.00')).toBe('118.0000')
    expect(await total('0', '118.00', '100.00')).toBe('118.0000')
    expect(await total('50.00', '147.50', '125.00')).toBe('147.5000')
  })

  it('saves its total to the paisa, as a typed quotation: three boxes at an accepted 220.00', async () => {
    vi.mocked(lineItemExGst).mockImplementation((qty, rate, pct) => Math.round(qty * rate * (1 - pct / 100) * 100) / 100)
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne).mockResolvedValueOnce(BASE_RFQ as any).mockResolvedValueOnce(null as any).mockResolvedValueOnce({ max_seq: '0' } as any).mockResolvedValueOnce(QUOTATION_ROW as any)
    vi.mocked(queryMany).mockReset()
    vi.mocked(queryMany).mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([{ ...RFQ_ITEMS[0], quantity: '3', requested_price: '220', product_mrp: '23.60', product_price: '20', product_discount_pct: '0', product_gst: '18', unit_factor: '10' }] as any)
    expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
    const saved = vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))![1] as unknown[]
    expect(saved.slice(12, 16)).toEqual(['559.3200', '50.3388', '50.3388', '660.0000'])
  })

  it('charges a price agreed to the paisa: below the MRP, at it, above it, and with none on file and a business discount', async () => {
    const quote = async (item: object, offered?: number) => {
      vi.mocked(query).mockClear()
      vi.mocked(lineItemExGst).mockImplementation((qty, rate, pct) => qty * rate * (1 - pct / 100))
      vi.mocked(queryOne).mockReset()
      vi.mocked(queryOne).mockResolvedValueOnce(BASE_RFQ as any)
        .mockResolvedValueOnce((offered == null ? null : { counter_items: [{ rfq_item_id: 'riq-1', offered_price: offered }] }) as any)
        .mockResolvedValueOnce({ max_seq: '0' } as any).mockResolvedValueOnce(QUOTATION_ROW as any)
      vi.mocked(queryMany).mockReset()
      vi.mocked(queryMany).mockResolvedValueOnce(BUSINESS_DISCOUNTS as any).mockResolvedValueOnce([{ ...RFQ_ITEMS[0], requested_price: null, ...item }] as any)
      expect((await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })).status).toBe(200)
      const line = vi.mocked(query).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotation_items'))![1] as unknown[]
      const saved = vi.mocked(queryOne).mock.calls.find(c => String(c[0]).includes('INSERT INTO quotations'))![1] as unknown[]
      return { rate: Math.round(Number(line[9]) * 100) / 100, discount: line[10], total: saved[15] }
    }
    const radio = { quantity: '2', product_mrp: '1180', product_price: '1000' }
    // Three at 218.77 below an MRP of 236.00: 656.31, not 200.00 less 7.3 % (656.32).
    expect(await quote({ quantity: '3', product_mrp: '236', product_price: '200' }, 218.77)).toEqual({ rate: 185.4, discount: 0, total: '656.3100' })
    // Two asked for at 1,000.00: 2,000.00, not 1,000.00 less 15.25 % (2,000.10).
    expect(await quote({ ...radio, requested_price: '1000' })).toEqual({ rate: 847.46, discount: 0, total: '2000.0000' })
    // At the MRP and above it, not the MRP less the buyer's 10 %.
    expect(await quote(radio, 1180)).toEqual({ rate: 1000, discount: 0, total: '2360.0000' })
    expect(await quote(radio, 1200)).toEqual({ rate: 1016.95, discount: 0, total: '2400.0000' })
    // No MRP on file: a hundred at 811.11, without the 10 % taken off again.
    expect(await quote({ quantity: '100', product_mrp: null, product_price: null }, 811.11)).toEqual({ rate: 687.38, discount: 0, total: '81111.0000' })
  })

  it('handles address without pincode', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ ...BASE_RFQ, business_address: '42 Main Rd, Chennai, Tamil Nadu' } as any)
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ max_seq: '0' } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })

  // --- Variant / sub-variant items ---

  it('builds correct line items for variant-level item', async () => {
    const variantItem = {
      ...RFQ_ITEMS[0],
      variant_id: '222e4567-e89b-12d3-a456-426614174002',
      variant_name: 'Blue',
      variant_price: '160',
      variant_mrp: '190',
      variant_discount_pct: '5',
    }
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce(BASE_RFQ as any)
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ max_seq: '0' } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)
    vi.mocked(queryMany)
      .mockResolvedValueOnce(BUSINESS_DISCOUNTS as any)
      .mockResolvedValueOnce([variantItem] as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })

  it('builds correct line items for sub_variant-level item', async () => {
    const svItem = {
      ...RFQ_ITEMS[0],
      variant_id: '222e4567-e89b-12d3-a456-426614174002',
      sub_variant_id: '333e4567-e89b-12d3-a456-426614174003',
      sv_price: '155',
      sv_mrp: '185',
      sv_discount_pct: '8',
      sub_variant_name: 'M',
    }
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce(BASE_RFQ as any)
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ max_seq: '0' } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)
    vi.mocked(queryMany)
      .mockResolvedValueOnce(BUSINESS_DISCOUNTS as any)
      .mockResolvedValueOnce([svItem] as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })

  // --- Sequence generation ---

  it('starts seq at 1 when no existing quotations', async () => {
    vi.mocked(queryOne).mockReset()
    vi.mocked(queryOne)
      .mockResolvedValueOnce(BASE_RFQ as any)
      .mockResolvedValueOnce(null as any)
      .mockResolvedValueOnce({ max_seq: null } as any)
      .mockResolvedValueOnce(QUOTATION_ROW as any)

    const res = await POST(postReq(), { params: Promise.resolve({ id: RFQ_ID }) })
    expect(res.status).toBe(200)
  })
})
