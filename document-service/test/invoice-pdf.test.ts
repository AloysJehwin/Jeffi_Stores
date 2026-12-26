import { vi, describe, it, expect, beforeEach } from 'vitest'

vi.mock('pdfkit', () => {
  function makeMockDoc() {
    let dataCb: ((c: Buffer) => void) | null = null
    let endCb: (() => void) | null = null
    const doc: Record<string, any> = {
      on: vi.fn().mockImplementation(function (event: string, cb: any) {
        if (event === 'data') dataCb = cb
        if (event === 'end') endCb = cb
        return doc
      }),
      end: vi.fn().mockImplementation(function () {
        dataCb?.(Buffer.from('mock-invoice-pdf'))
        endCb?.()
      }),
      font: vi.fn().mockReturnThis(),
      fontSize: vi.fn().mockReturnThis(),
      fillColor: vi.fn().mockReturnThis(),
      fillOpacity: vi.fn().mockReturnThis(),
      strokeColor: vi.fn().mockReturnThis(),
      lineWidth: vi.fn().mockReturnThis(),
      text: vi.fn().mockReturnThis(),
      moveDown: vi.fn().mockReturnThis(),
      moveTo: vi.fn().mockReturnThis(),
      lineTo: vi.fn().mockReturnThis(),
      stroke: vi.fn().mockReturnThis(),
      fill: vi.fn().mockReturnThis(),
      rect: vi.fn().mockReturnThis(),
      circle: vi.fn().mockReturnThis(),
      image: vi.fn().mockReturnThis(),
      opacity: vi.fn().mockReturnThis(),
      addPage: vi.fn().mockReturnThis(),
      switchToPage: vi.fn().mockReturnThis(),
      save: vi.fn().mockReturnThis(),
      restore: vi.fn().mockReturnThis(),
      translate: vi.fn().mockReturnThis(),
      rotate: vi.fn().mockReturnThis(),
      scale: vi.fn().mockReturnThis(),
      polygon: vi.fn().mockReturnThis(),
      path: vi.fn().mockReturnThis(),
      bufferedPageRange: vi.fn().mockReturnValue({ start: 0, count: 1 }),
      heightOfString: vi.fn().mockReturnValue(20),
      widthOfString: vi.fn().mockReturnValue(100),
      x: 50,
      y: 100,
      page: { width: 595.28, height: 841.89, margins: { top: 0, bottom: 0, left: 0, right: 0 } },
    }
    return doc
  }
  return { default: vi.fn().mockImplementation(function () { return makeMockDoc() }) }
})

vi.mock('qrcode', () => ({
  default: { toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,mockqr') },
  toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,mockqr'),
}))

// No line unless a test asks for one; the lookup itself is covered in lib/powered-by.test.ts.
vi.mock('../src/lib/powered-by', () => ({ invoicePoweredBy: vi.fn().mockResolvedValue(null) }))

import PDFDocument from 'pdfkit'
import { defaultsForCountry } from '@jeffi/i18n'
import { invoicePoweredBy } from '../src/lib/powered-by'
import { generateInvoicePDF } from '../src/lib/invoice-pdf'
import type { InvoiceOrder, InvoiceOrderItem, InvoiceBusinessSettings, InvoiceBuyerAddress } from '../src/lib/invoice-pdf'

const mockBusiness: InvoiceBusinessSettings = {
  gstin: '22AAAAA0000A1Z5',
  legalName: 'Jeffi Stores Pvt Ltd',
  tradeName: 'Jeffi Stores',
  address: 'Station Road, Raipur',
  state: 'Chhattisgarh',
  stateCode: '22',
  phone: '+91 96853 54099',
  email: 'jeffistoress@gmail.com',
  bankName: 'HDFC Bank',
  bankAccount: '12345678901',
  bankIfsc: 'HDFC0001234',
  bankBranch: 'Raipur Main',
}

const mockOrder: InvoiceOrder = {
  order_number: 'ORD-001',
  invoice_number: 'JS/2025-26/001',
  invoice_date: '2025-06-01T10:00:00.000Z',
  customer_name: 'Alice Kumar',
  subtotal: 1000,
  tax_amount: 180,
  total_amount: 1180,
  discount_amount: 0,
  shipping_amount: 0,
  taxable_amount: 847.46,
  cgst_amount: 76.27,
  sgst_amount: 76.27,
  igst_amount: 0,
  is_igst: false,
  buyer_gstin: null,
  order_date: '2025-06-01T09:00:00.000Z',
  payment_mode: 'Online Payment',
  tracking_number: '',
  shipped_at: '',
  shipping_method: '',
  destination: 'Raipur, Chhattisgarh',
  irn: null,
  irn_ack_no: null,
  irn_ack_dt: null,
  signed_qr_code: null,
  payment_link_url: null,
  eway_bill_no: null,
}

const mockItems: InvoiceOrderItem[] = [
  {
    product_name: 'Widget A',
    hsn_code: '8481',
    gst_rate: 18,
    quantity: 2,
    unit_price: 500,
    total_price: 1000,
    taxable_amount: 847.46,
    cgst_amount: 76.27,
    sgst_amount: 76.27,
    igst_amount: 0,
    buy_mode: 'unit',
    buy_unit: null,
  },
]

const mockBuyer: InvoiceBuyerAddress = {
  full_name: 'Alice Kumar',
  address_line1: '123 Main St',
  address_line2: null,
  city: 'Raipur',
  state: 'Chhattisgarh',
  postal_code: '492001',
  phone: '9876543210',
}

describe('invoice-pdf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('generateInvoicePDF', () => {
    it('returns a Buffer', async () => {
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('produces non-empty buffer', async () => {
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(result.length).toBeGreaterThan(0)
    })

    it('generates PDF with IGST when is_igst is true', async () => {
      const igstOrder = { ...mockOrder, is_igst: true, igst_amount: 152.54, cgst_amount: 0, sgst_amount: 0 }
      const result = await generateInvoicePDF(igstOrder, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('includes billing address when different from shipping', async () => {
      const billingAddress: InvoiceBuyerAddress = {
        full_name: 'Alice Kumar',
        address_line1: '456 Business Rd',
        address_line2: 'Floor 2',
        city: 'Mumbai',
        state: 'Maharashtra',
        postal_code: '400001',
        phone: '9999999999',
      }
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer, billingAddress)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('names one place of supply for a buyer billed apart, in the block it was taken from; without one each block its own state', async () => {
      const printed = () =>
        vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
      const places = (lines: string[]) => lines.filter(l => /^Place of Supply/.test(l))
      const chennai: InvoiceBuyerAddress = { ...mockBuyer, full_name: 'Asha Traders', city: 'Chennai', state: 'Tamil Nadu', postal_code: '600002' }
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...mockOrder, buyer_gstin: '33AAAPS1234S1ZH', place_of_supply: 'Tamil Nadu', place_of_supply_block: 'buyer' }, mockItems, mockBusiness, mockBuyer, chennai)
      const registered = printed()
      expect(places(registered)).toEqual(['Place of Supply  : Tamil Nadu'])
      expect(registered.indexOf('Place of Supply  : Tamil Nadu')).toBeGreaterThan(registered.indexOf('Buyer (Bill to)'))
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...mockOrder, place_of_supply: 'Chhattisgarh', place_of_supply_block: 'consignee' }, mockItems, mockBusiness, mockBuyer, chennai)
      const shipped = printed()
      expect(places(shipped)).toEqual(['Place of Supply  : Chhattisgarh'])
      const at = shipped.indexOf('Place of Supply  : Chhattisgarh')
      expect(at).toBeGreaterThan(shipped.indexOf('Consignee (Ship to)'))
      expect(at).toBeLessThan(shipped.indexOf('Buyer (Bill to)'))
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(places(printed())).toEqual(['Place of Supply  : Chhattisgarh', 'Place of Supply  : Chhattisgarh'])
    })

    it('generates cancelled/voided invoice', async () => {
      const result = await generateInvoicePDF(
        mockOrder,
        mockItems,
        mockBusiness,
        mockBuyer,
        undefined,
        true,
        'CANCELLED'
      )
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles order with signed QR code', async () => {
      const orderWithQr = { ...mockOrder, signed_qr_code: 'base64-qr-data' }
      const result = await generateInvoicePDF(orderWithQr, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles order with IRN details', async () => {
      const orderWithIrn = {
        ...mockOrder,
        irn: 'abc123irn',
        irn_ack_no: 'ACK001',
        irn_ack_dt: '2025-06-01',
      }
      const result = await generateInvoicePDF(orderWithIrn, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles multiple items', async () => {
      const multiItems: InvoiceOrderItem[] = [
        ...mockItems,
        {
          product_name: 'Gadget B',
          hsn_code: '8542',
          gst_rate: 12,
          quantity: 1,
          unit_price: 250,
          total_price: 250,
          taxable_amount: 223.21,
          cgst_amount: 13.39,
          sgst_amount: 13.39,
          igst_amount: 0,
          buy_mode: 'unit',
          buy_unit: null,
        },
      ]
      const result = await generateInvoicePDF(mockOrder, multiItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles discount and shipping amounts', async () => {
      const orderWithDiscount = {
        ...mockOrder,
        discount_amount: 100,
        shipping_amount: 50,
      }
      const result = await generateInvoicePDF(orderWithDiscount, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with buy_unit set', async () => {
      const itemsWithUnit: InvoiceOrderItem[] = [{ ...mockItems[0], buy_mode: 'box', buy_unit: 'Box of 12' }]
      const result = await generateInvoicePDF(mockOrder, itemsWithUnit, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles buyer with address_line2', async () => {
      const buyer2 = { ...mockBuyer, address_line2: 'Near Bus Stand' }
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, buyer2)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles buyer_gstin when provided', async () => {
      const orderWithGstin = { ...mockOrder, buyer_gstin: '27BBBBB1111B1Z5' }
      const result = await generateInvoicePDF(orderWithGstin, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('generates cancelled invoice with default CANCELLED label when voidLabel omitted', async () => {
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer, undefined, true, undefined)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles eway_bill_no present', async () => {
      const orderWithEwb = { ...mockOrder, eway_bill_no: 'EWB12345678901' }
      const result = await generateInvoicePDF(orderWithEwb, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles IRN present but irn_ack_no and irn_ack_dt absent', async () => {
      const orderIrnOnly = { ...mockOrder, irn: 'abc123irn', irn_ack_no: null, irn_ack_dt: null }
      const result = await generateInvoicePDF(orderIrnOnly, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with buy_mode weight (isMeasured = true)', async () => {
      const weightItems: InvoiceOrderItem[] = [{ ...mockItems[0], buy_mode: 'weight', buy_unit: 'kg', quantity: 1.5 }]
      const result = await generateInvoicePDF(mockOrder, weightItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with buy_mode length (isMeasured = true)', async () => {
      const lengthItems: InvoiceOrderItem[] = [{ ...mockItems[0], buy_mode: 'length', buy_unit: 'm', quantity: 3.25 }]
      const result = await generateInvoicePDF(mockOrder, lengthItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('calculates MRP-based discount percentage when mrp is set', async () => {
      const itemsWithMrp: InvoiceOrderItem[] = [{ ...mockItems[0], mrp: 600, quantity: 2, total_price: 1000 }]
      const result = await generateInvoicePDF(mockOrder, itemsWithMrp, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('shows zero discount label when mrp equals selling price (no discount)', async () => {
      const itemsNoDisc: InvoiceOrderItem[] = [{ ...mockItems[0], mrp: 500, quantity: 2, total_price: 1000 }]
      const result = await generateInvoicePDF(mockOrder, itemsNoDisc, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('calculates discount from discount_amount when mrp is null', async () => {
      const itemsDiscAmt: InvoiceOrderItem[] = [{ ...mockItems[0], mrp: null, discount_amount: 100, total_price: 900 }]
      const result = await generateInvoicePDF(mockOrder, itemsDiscAmt, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with mrp = 0 (falls back to discount_amount path)', async () => {
      const itemsMrpZero: InvoiceOrderItem[] = [{ ...mockItems[0], mrp: 0, discount_amount: 50, total_price: 950 }]
      const result = await generateInvoicePDF(mockOrder, itemsMrpZero, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles business_discount_amount > 0', async () => {
      const orderBizDisc = { ...mockOrder, business_discount_amount: 80 }
      const result = await generateInvoicePDF(orderBizDisc, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles round-off row when total_amount differs from tax sum', async () => {
      // Force a roundOff >= 0.01 by making total_amount differ from taxable+tax+shipping-discount
      const orderRound = {
        ...mockOrder,
        total_amount: 1180.5,
        taxable_amount: 847.46,
        cgst_amount: 76.27,
        sgst_amount: 76.27,
        igst_amount: 0,
        shipping_amount: 0,
        discount_amount: 0,
        business_discount_amount: 0,
      }
      const result = await generateInvoicePDF(orderRound, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles business with no phone but has email', async () => {
      const bizNoPhone = { ...mockBusiness, phone: '' }
      const result = await generateInvoicePDF(mockOrder, mockItems, bizNoPhone, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles business with no email', async () => {
      const bizNoEmail = { ...mockBusiness, email: '' }
      const result = await generateInvoicePDF(mockOrder, mockItems, bizNoEmail, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles business with no phone and no email', async () => {
      const bizMinimal = { ...mockBusiness, phone: '', email: '' }
      const result = await generateInvoicePDF(mockOrder, mockItems, bizMinimal, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles order with payment_link_url (pay QR generated)', async () => {
      const orderWithPayQR = { ...mockOrder, payment_link_url: 'https://pay.example.com/xyz' }
      const result = await generateInvoicePDF(orderWithPayQR, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles both signed_qr_code and payment_link_url together', async () => {
      const orderBothQR = {
        ...mockOrder,
        signed_qr_code: 'qr-data-string',
        payment_link_url: 'https://pay.example.com/xyz',
      }
      const result = await generateInvoicePDF(orderBothQR, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles IGST order with is_igst HSN table', async () => {
      const igstOrder = {
        ...mockOrder,
        is_igst: true,
        igst_amount: 152.54,
        cgst_amount: 0,
        sgst_amount: 0,
      }
      const igstItems: InvoiceOrderItem[] = [{ ...mockItems[0], igst_amount: 152.54, cgst_amount: 0, sgst_amount: 0 }]
      const result = await generateInvoicePDF(igstOrder, igstItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with null hsn_code (falls back to N/A key in HSN map)', async () => {
      const itemsNoHsn: InvoiceOrderItem[] = [{ ...mockItems[0], hsn_code: null }]
      const result = await generateInvoicePDF(mockOrder, itemsNoHsn, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles buyer state with a known state code (renderAddressBlock stateCode branch)', async () => {
      const buyerKarnataka: InvoiceBuyerAddress = {
        ...mockBuyer,
        state: 'Karnataka',
      }
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, buyerKarnataka)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles buyer state with unknown state (empty stateCode)', async () => {
      const buyerUnknown: InvoiceBuyerAddress = {
        ...mockBuyer,
        state: 'Atlantis',
      }
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, buyerUnknown)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles buyer with no phone in address block', async () => {
      const buyerNoPhone: InvoiceBuyerAddress = {
        ...mockBuyer,
        phone: '',
      }
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, buyerNoPhone)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles zero total_amount (numberToWords zero branch)', async () => {
      const zeroOrder = {
        ...mockOrder,
        total_amount: 0,
        taxable_amount: 0,
        cgst_amount: 0,
        sgst_amount: 0,
        igst_amount: 0,
        subtotal: 0,
        tax_amount: 0,
        discount_amount: 0,
        shipping_amount: 0,
      }
      const zeroItems: InvoiceOrderItem[] = [
        {
          ...mockItems[0],
          total_price: 0,
          taxable_amount: 0,
          cgst_amount: 0,
          sgst_amount: 0,
          igst_amount: 0,
          unit_price: 0,
        },
      ]
      const result = await generateInvoicePDF(zeroOrder, zeroItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles large total_amount (crore/lakh/thousand branches in numberToWords)', async () => {
      const largeOrder = {
        ...mockOrder,
        total_amount: 12345678.5,
        taxable_amount: 10463286.44,
        cgst_amount: 941095.78,
        sgst_amount: 941095.78,
        igst_amount: 0,
        subtotal: 12345678.5,
        tax_amount: 1882191.56,
      }
      const result = await generateInvoicePDF(largeOrder, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles order with tracking_number and shipped_at set', async () => {
      const orderTracked = {
        ...mockOrder,
        tracking_number: 'TRACK123',
        shipped_at: '2025-06-02T12:00:00.000Z',
        shipping_method: 'Speed Post',
      }
      const result = await generateInvoicePDF(orderTracked, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })

    it("names an Indian order's kind of payment under Mode/Terms of Payment; one paid online keeps Online Payment", async () => {
      const lines = () =>
        vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...mockOrder, payment_mode: '', payment_terms_key: 'tally.paymentMode.cod' }, mockItems, mockBusiness, mockBuyer)
      expect(lines()).toContain('Cash on Delivery')
      expect(lines()).not.toContain('Online Payment')
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(lines()).toContain('Online Payment')
    })

    it('handles itemsSubtotal = 0 (bizDiscount proration guard)', async () => {
      const zeroItems: InvoiceOrderItem[] = [
        {
          ...mockItems[0],
          total_price: 0,
          taxable_amount: 0,
          cgst_amount: 0,
          sgst_amount: 0,
          igst_amount: 0,
          unit_price: 0,
        },
      ]
      const orderBizDisc = {
        ...mockOrder,
        business_discount_amount: 10,
        total_amount: 0,
        taxable_amount: 0,
        cgst_amount: 0,
        sgst_amount: 0,
      }
      const result = await generateInvoicePDF(orderBizDisc, zeroItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
    })
  })

  describe('Made with Jeffi Commerce line', () => {
    const label = 'Made with Jeffi Commerce · Create your store'
    const href = 'https://ecom.test/?ref=halo&utm_source=jeffi_invoice&utm_medium=powered_by&utm_campaign=halo'
    const textCalls = () => vi.mocked(PDFDocument).mock.results.flatMap(r => (r.value as any)?.text?.mock.calls ?? [])

    it('prints the store credit as a link in the footer when the store shows it', async () => {
      vi.mocked(invoicePoweredBy).mockResolvedValueOnce({ label, href })
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
      expect(invoicePoweredBy).toHaveBeenCalledWith('en', 'en')
      const call = textCalls().find((c: any[]) => c[0] === label)
      expect(call?.[3]).toMatchObject({ link: href, align: 'center' })
    })

    it('prints no credit line when the plan or the store hides it', async () => {
      const result = await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(result).toBeInstanceOf(Buffer)
      expect(textCalls().some((c: any[]) => c[0] === label)).toBe(false)
    })
  })

  describe('a store abroad, next to the same invoice in India', () => {
    const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    // 20:00 UTC on 31 Dec: still 31 Dec in Berlin, already 1 Jan in India.
    const AT = '2026-12-31T20:00:00Z'
    const printed = () =>
      vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
    const has = (lines: string[], re: RegExp) => lines.some(l => re.test(l))

    it('prints a plain euro Invoice abroad, with no GST, HSN, place of supply or amount in words, on the store day', async () => {
      const euroOrder: InvoiceOrder = {
        ...mockOrder, invoice_date: AT, order_date: AT, currency: 'EUR', payment_mode: 'PayPal (EUR)',
        tax_amount: 0, taxable_amount: 1000, cgst_amount: 0, sgst_amount: 0, total_amount: 1000,
      }
      const euroItems = [{ ...mockItems[0], gst_rate: 0, taxable_amount: 1000, cgst_amount: 0, sgst_amount: 0 }]
      const berlin: InvoiceBuyerAddress = { ...mockBuyer, city: 'Berlin', state: '', postal_code: '10115', country_code: 'DE' }
      // A business buyer: the company above the name, and the tax ID the GSTIN column holds abroad.
      await generateInvoicePDF({ ...euroOrder, buyer_gstin: 'DE123456789' }, euroItems, { ...mockBusiness, region: DE }, { ...berlin, company: 'Beispiel Handels GmbH' })
      const toCompany = printed()
      expect(has(toCompany, new RegExp(`^Beispiel Handels GmbH\\n${mockBuyer.full_name}\\n`))).toBe(true)
      expect(has(toCompany, /^Tax ID\s+: DE123456789$/)).toBe(true)
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(euroOrder, euroItems, { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE }, berlin)
      const abroad = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...mockOrder, invoice_date: AT, order_date: AT }, mockItems, mockBusiness, mockBuyer)
      const india = printed()

      expect(abroad).toContain('Invoice')
      expect(abroad).not.toContain('Tax Invoice')
      expect(india).toContain('Tax Invoice')
      expect(has([...abroad, ...india], /^Tax ID/)).toBe(false)

      for (const re of [/GSTIN/, /HSN\/SAC/, /^(CGST|SGST|IGST)$/, /Place of Supply/, /^INR .* Only$/, /in words/]) {
        expect(has(abroad, re)).toBe(false)
      }
      expect(india).toContain('GSTIN/UIN: 22AAAAA0000A1Z5')
      expect(india).toContain('HSN/SAC')
      expect(india).toContain('CGST')
      expect(has(india, /Place of Supply/)).toBe(true)
      expect(has(india, /^INR .* Only$/)).toBe(true)

      // The total's mark: the rupee's on an Indian invoice, the currency's code elsewhere.
      expect(abroad).toContain('EUR')
      expect(abroad).toContain('1,000.00')
      expect(abroad).not.toContain('Rs.')
      expect(india).toContain('Rs.')
      expect(india).toContain('1,180.00')

      // Paid with a method the store set up: its name. Not paid online: nothing says so, while India keeps its words.
      expect(abroad).toContain('PayPal (EUR)')
      expect(abroad).not.toContain('Online Payment')
      expect(india).toContain('Online Payment')
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...euroOrder, payment_mode: '' }, euroItems, { ...mockBusiness, region: DE }, berlin)
      expect(printed()).not.toContain('Online Payment')

      expect(abroad).toContain('31-Dec-26')
      expect(abroad).not.toContain('1-Jan-27')
      expect(india).toContain('1-Jan-27')

      expect(abroad).toContain('Hauptstraße 5,\n10115 Berlin,\nGermany')
      expect(has(abroad, /\n10115 Berlin\nGermany$/)).toBe(true)
      expect(has(india, /\nChhattisgarh - 492001, India$/)).toBe(true)
    })

    it('prints the tax a German order holds per rate with the tax ID, and an American one above the total', async () => {
      const goods = [{ ...mockItems[0], quantity: 1, unit_price: 119, total_price: 119, gst_rate: 19, taxable_amount: 100, cgst_amount: 0, sgst_amount: 0 }]
      const none = { tax_amount: 0, taxable_amount: 100, cgst_amount: 0, sgst_amount: 0 }
      const VAT = [{ name: 'VAT', rate: 19, taxable: 100, amount: 19 }]
      await generateInvoicePDF({ ...mockOrder, ...none, currency: 'EUR', subtotal: 119, total_amount: 119, tax_lines: VAT, prices_include_tax: true }, goods, { ...mockBusiness, taxId: 'DE123456789', region: DE }, mockBuyer)
      const german = printed()
      expect(german).toContain('Tax ID : DE123456789')
      expect(german.slice(german.indexOf('Net amount'))).toEqual(expect.arrayContaining(['VAT 19%', '100.00', '19.00']))
      expect(german.filter(l => l === 'VAT 19%')).toHaveLength(1)
      expect(german).not.toContain('ROUND OFF')
      vi.mocked(PDFDocument).mockClear()
      const US = { country: 'US', isIndia: false, ...defaultsForCountry('US') }
      await generateInvoicePDF({ ...mockOrder, ...none, currency: 'USD', subtotal: 100, total_amount: 107.25, tax_lines: [{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: 7.25 }], prices_include_tax: false },
        [{ ...goods[0], unit_price: 100, total_price: 100 }], { ...mockBusiness, region: US }, mockBuyer)
      const american = printed()
      expect(american.indexOf('Sales tax 7.25%')).toBeLessThan(american.indexOf('Total'))
      expect(american.filter(l => l === '7.25')).toHaveLength(2)
      expect(american).not.toContain('ROUND OFF')
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...mockOrder, tax_lines: VAT }, mockItems, { ...mockBusiness, taxId: 'DE123456789' }, mockBuyer)
      expect(has(printed(), /VAT 19%|Net amount|DE123456789/)).toBe(false)
    })

    it('names the rate behind each line when an order abroad holds more than one; a paid service reads UNIT there and NOS in India', async () => {
      const VATS = [{ name: 'VAT', rate: 19, taxable: 210.08, amount: 39.92 }, { name: 'VAT', rate: 7, taxable: 186.92, amount: 13.08 }]
      const line = (product_name: string, gst_rate: number, total_price: number) =>
        ({ ...mockItems[0], product_name, gst_rate, quantity: 1, unit_price: total_price, total_price, taxable_amount: total_price, cgst_amount: 0, sgst_amount: 0, buy_unit: 'unit' })
      const service = { ...line('Assembly - Laptop Stand', 19, 50), buy_unit: null, is_addon: true }
      const order = { ...mockOrder, tax_amount: 0, taxable_amount: 450, cgst_amount: 0, sgst_amount: 0, currency: 'EUR', subtotal: 450, total_amount: 450, tax_lines: VATS, prices_include_tax: true }
      await generateInvoicePDF(order, [line('Laptop Stand', 7, 200), line('Wireless Mouse', 19, 200), service], { ...mockBusiness, region: DE }, mockBuyer)
      const mixed = printed()
      expect(mixed).toEqual(expect.arrayContaining(['Laptop Stand (VAT 7%)', 'Wireless Mouse (VAT 19%)', 'Assembly - Laptop Stand (VAT 19%)', '1 UNIT']))
      expect(mixed).not.toContain('1 NOS')
      vi.mocked(PDFDocument).mockClear()
      // One rate: the lines read as before.
      await generateInvoicePDF({ ...order, tax_lines: [VATS[0]] }, [line('Wireless Mouse', 19, 200), service], { ...mockBusiness, region: DE }, mockBuyer)
      const single = printed()
      expect(single).toEqual(expect.arrayContaining(['Wireless Mouse', 'Assembly - Laptop Stand', '1 UNIT']))
      expect(has(single, /\(VAT/)).toBe(false)
      vi.mocked(PDFDocument).mockClear()
      // India: NOS for the service, and no rate behind a line, its GST column holds it.
      await generateInvoicePDF(mockOrder, [mockItems[0], { ...service, gst_rate: 18, hsn_code: '9987' }], mockBusiness, mockBuyer)
      const india = printed()
      expect(india).toContain('1 NOS')
      expect(has(india, /\((VAT|GST)/)).toBe(false)
    })

    it("heads a German paper's price column Einzelpreis, counts pieces in Stk. and keeps Gesamtsumme in one line; English and Indian papers read as before", async () => {
      // A paper in another language wraps the text call: each render keeps the mock that records it.
      const render = async (...args: Parameters<typeof generateInvoicePDF>) => {
        let text: any
        const make = vi.mocked(PDFDocument).getMockImplementation() as any
        vi.mocked(PDFDocument).mockImplementationOnce(function (this: unknown, ...a: unknown[]) {
          const d = make.apply(this, a)
          // Words as wide as they print, so Total keeps its 40 points.
          d.widthOfString = vi.fn((s: string) => String(s).length * 4)
          text = d.text
          return d
        } as any)
        await generateInvoicePDF(...args)
        return text.mock.calls as any[][]
      }
      const lines = (calls: any[][]) => calls.map(c => String(c[0]))
      const goods = { ...mockItems[0], gst_rate: 0, taxable_amount: 1000, cgst_amount: 0, sgst_amount: 0, buy_unit: 'unit' }
      const service = { ...goods, product_name: 'Montage', quantity: 1, unit_price: 50, total_price: 50, taxable_amount: 50, buy_unit: null, is_addon: true }
      const euro = { ...mockOrder, currency: 'EUR', tax_amount: 0, taxable_amount: 1050, cgst_amount: 0, sgst_amount: 0, subtotal: 1050, total_amount: 1050 }
      const german = await render({ ...euro, recipient_locale: 'de' }, [{ ...goods, mrp: 600 }, service], { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE }, { ...mockBuyer, city: 'Wien', state: '', postal_code: '1010', country_code: 'AT' })
      expect(lines(german)).toEqual(expect.arrayContaining(['Einzelpreis', '2 Stk.', '1 Stk.', 'Stk.', '16,67\u00a0%', 'Hauptstraße 5,\n10115 Berlin,\nDeutschland']))
      expect(has(lines(german), /\n1010 Wien\nÖsterreich$/)).toBe(true)
      expect(has(lines(german), /^Satz$|UNIT/)).toBe(false)
      expect(german.find(c => c[0] === 'Gesamtsumme')?.[3]).toMatchObject({ width: 44 })
      const english = await render(euro, [goods, service], { ...mockBusiness, region: DE }, mockBuyer)
      expect(lines(english)).toEqual(expect.arrayContaining(['Rate', '2 UNIT', '1 UNIT']))
      expect(english.filter(c => c[0] === 'Total').some(c => c[3]?.width === 40)).toBe(true)
      // An Indian store's paper in German keeps India's units.
      const indian = await render({ ...mockOrder, recipient_locale: 'de' }, [{ ...mockItems[0], buy_unit: 'unit' }, { ...service, gst_rate: 18, hsn_code: '9987' }], mockBusiness, mockBuyer)
      expect(lines(indian)).toEqual(expect.arrayContaining(['2 UNIT', '1 NOS']))
      vi.mocked(PDFDocument).mockClear()
    })

    it("writes a German invoice's amounts and quantities the German way and its total with its sign on one line of its column; English and Indian invoices print as before", async () => {
      const render = async (...args: Parameters<typeof generateInvoicePDF>) => {
        let doc: any
        let text: any
        const make = vi.mocked(PDFDocument).getMockImplementation() as any
        vi.mocked(PDFDocument).mockImplementationOnce(function (this: unknown, ...a: unknown[]) {
          doc = make.apply(this, a)
          doc.widthOfString = vi.fn((s: string) => String(s).length * 4)
          text = doc.text
          return doc
        } as any)
        await generateInvoicePDF(...args)
        return { calls: text.mock.calls as any[][], sizes: doc.fontSize.mock.calls.map((c: any[]) => c[0]) }
      }
      const lines = (calls: any[][]) => calls.map(c => String(c[0]))
      const big = 12345678.9
      const pellets = { ...mockItems[0], gst_rate: 0, quantity: 1.5, unit_price: big / 1.5, total_price: big, taxable_amount: big, cgst_amount: 0, sgst_amount: 0, buy_mode: 'weight', buy_unit: 'kg' }
      const euro = { ...mockOrder, currency: 'EUR', tax_amount: 0, taxable_amount: big, cgst_amount: 0, sgst_amount: 0, subtotal: big, total_amount: big }
      const german = await render({ ...euro, recipient_locale: 'de' }, [pellets], { ...mockBusiness, region: DE }, mockBuyer)
      expect(lines(german.calls)).toEqual(expect.arrayContaining(['1,500 kg', '8.230.452,60', '12.345.678,90', '12.345.678,90\u00a0€']))
      expect(has(lines(german.calls), /12,345,678\.90|EUR/)).toBe(false)
      // 15 signs at 4 points are 60, wider than the amount column: one line, at the size that fits it.
      const total = german.calls.find(c => c[0] === '12.345.678,90\u00a0€')?.[3]
      expect(total).toMatchObject({ align: 'right', lineBreak: false })
      expect(german.sizes).toContain(Math.floor((9 * (total.width - 2) * 10) / 60) / 10)
      const english = await render(euro, [pellets], { ...mockBusiness, region: DE }, mockBuyer)
      expect(lines(english.calls)).toEqual(expect.arrayContaining(['1.500 KG', '12,345,678.90', 'EUR']))
      // An Indian store's paper in German keeps its rupees, lakhs and quantities.
      const indian = await render({ ...mockOrder, recipient_locale: 'de' }, [{ ...mockItems[0], quantity: 1.5, buy_mode: 'weight', buy_unit: 'kg' }], mockBusiness, mockBuyer)
      expect(lines(indian.calls)).toEqual(expect.arrayContaining(['1.500 KG']))
      expect(has(lines(indian.calls), /,\d{2}$|€/)).toBe(false)
      vi.mocked(PDFDocument).mockClear()
    })

    it('keeps GST on an Indian invoice to a buyer abroad, whose address ends with their country', async () => {
      const dubai: InvoiceBuyerAddress = { ...mockBuyer, city: 'Dubai', state: '', postal_code: '', country_code: 'AE' }
      await generateInvoicePDF(mockOrder, mockItems, mockBusiness, dubai)
      const lines = printed()
      expect(lines).toContain('Tax Invoice')
      expect(lines).toContain('GSTIN/UIN: 22AAAAA0000A1Z5')
      expect(has(lines, /\nDubai\nUnited Arab Emirates$/)).toBe(true)
      expect(has(lines, /, India$/)).toBe(false)
    })
  })

  it('sums the tax in a row per HSN and rate, goods without a code too; the total stays', async () => {
    const table = async (igst: boolean) => {
      vi.mocked(PDFDocument).mockClear()
      const line = (hsn_code: string | null, gst_rate: number, taxable: number): InvoiceOrderItem => {
        const tax = (taxable * gst_rate) / 100
        return { ...mockItems[0], hsn_code, gst_rate, taxable_amount: taxable, total_price: taxable + tax, cgst_amount: igst ? 0 : tax / 2, sgst_amount: igst ? 0 : tax / 2, igst_amount: igst ? tax : 0 }
      }
      const items = [line(null, 18, 1000), line('6109', 5, 400), line(null, 5, 200), line('6109', 18, 1200), line(null, 18, 100)]
      const sums = igst ? { is_igst: true, igst_amount: 444, cgst_amount: 0, sgst_amount: 0 } : { cgst_amount: 222, sgst_amount: 222 }
      await generateInvoicePDF({ ...mockOrder, taxable_amount: 2900, total_amount: 3344, ...sums }, items, mockBusiness, mockBuyer)
      const lines = vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
      const width = igst ? 5 : 7
      const from = lines.findIndex((s, i) => s === 'N/A' && lines[i + 1] === '1,100.00')
      return Array.from({ length: 4 }, (_, i) => lines.slice(from + i * width, from + (i + 1) * width)).concat([lines.slice(from + 4 * width, from + 4 * width + (igst ? 4 : 5))])
    }
    expect(await table(false)).toEqual([
      ['N/A', '1,100.00', '9%', '99.00', '9%', '99.00', '198.00'],
      ['6109', '400.00', '2.5%', '10.00', '2.5%', '10.00', '20.00'],
      ['N/A', '200.00', '2.5%', '5.00', '2.5%', '5.00', '10.00'],
      ['6109', '1,200.00', '9%', '108.00', '9%', '108.00', '216.00'],
      ['Total', '2,900.00', '222.00', '222.00', '444.00'],
    ])
    expect(await table(true)).toEqual([
      ['N/A', '1,100.00', '18%', '198.00', '198.00'],
      ['6109', '400.00', '5%', '20.00', '20.00'],
      ['N/A', '200.00', '5%', '10.00', '10.00'],
      ['6109', '1,200.00', '18%', '216.00', '216.00'],
      ['Total', '2,900.00', '444.00', '444.00'],
    ])
  })

  it("prints a pack's price beside the pack, not the price of one piece", async () => {
    await generateInvoicePDF({ ...mockOrder, total_amount: 10620 }, [{ ...mockItems[0], quantity: 2, mrp: 118, unit_price: 106.2, total_price: 10620, taxable_amount: 9000, cgst_amount: 810, sgst_amount: 810, buy_unit: 'box', sold_unit_factor: 50 }], mockBusiness, mockBuyer)
    const lines = vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
    expect(lines).toContain('5,900.00')
    expect(lines).not.toContain('118.00')
    expect(lines).toContain('10.00%')
  })

  describe('a business discount, with and without GST', () => {
    const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const printed = () =>
      vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))

    it('is taken off once on a paper without GST, abroad and on an Indian bill of supply: no false round-off, the same total', async () => {
      // Goods 100 less a business discount of 10: the paper totals 90.
      const order: InvoiceOrder = {
        ...mockOrder, subtotal: 100, tax_amount: 0, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0,
        total_amount: 90, business_discount_amount: 10,
      }
      const items: InvoiceOrderItem[] = [
        { ...mockItems[0], quantity: 1, unit_price: 100, total_price: 100, gst_rate: 0, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0 },
      ]
      await generateInvoicePDF({ ...order, currency: 'EUR' }, items, { ...mockBusiness, region: DE }, mockBuyer)
      const abroad = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(order, items, mockBusiness, mockBuyer, undefined, false, undefined, true)
      const billOfSupply = printed()

      for (const lines of [abroad, billOfSupply]) {
        expect(lines).not.toContain('BUSINESS DISCOUNT')
        expect(lines).not.toContain('-10.00')
        expect(lines).not.toContain('ROUND OFF')
        expect(lines).not.toContain('10.00')
        expect(lines).toContain('90.00')
      }
      expect(abroad).toContain('EUR')
      expect(billOfSupply).toContain('Rs.')
    })

    it('keeps its row on a paper with GST, whose taxable value comes before it', async () => {
      // 1,000 with GST (847.46 + 76.27 + 76.27) less a business discount of 118: 882.
      await generateInvoicePDF({ ...mockOrder, business_discount_amount: 118, total_amount: 882 }, mockItems, mockBusiness, mockBuyer)
      const lines = printed()
      expect(lines).toContain('BUSINESS DISCOUNT')
      expect(lines).toContain('-118.00')
      expect(lines).not.toContain('ROUND OFF')
      expect(lines).toContain('882.00')
    })
  })

  it('names the cash on delivery fee instead of calling it a round-off', async () => {
    vi.mocked(PDFDocument).mockClear()
    // 1,000 with GST and a fee of 50.
    await generateInvoicePDF({ ...mockOrder, cod_fee_amount: 50, total_amount: 1050 }, mockItems, mockBusiness, mockBuyer)
    const lines = vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
    expect(lines).toContain('COD HANDLING FEE')
    expect(lines).toContain('50.00')
    expect(lines).not.toContain('ROUND OFF')
    expect(lines).toContain('1,050.00')
  })

  describe('the bank block', () => {
    const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const printed = () =>
      vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))

    it('abroad is left out without an account and names an IBAN and a BIC, never a lone &; the Indian one reads as before', async () => {
      const berlin = { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE }
      const euro: InvoiceOrder = { ...mockOrder, currency: 'EUR' }
      await generateInvoicePDF(euro, mockItems, { ...berlin, bankName: '', bankAccount: '', bankIfsc: '', bankBranch: '' }, mockBuyer)
      const none = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(euro, mockItems, { ...berlin, bankName: 'Deutsche Bank', bankAccount: 'DE89370400440532013000', bankIfsc: 'DEUTDEFF', bankBranch: '' }, mockBuyer)
      const bic = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(euro, mockItems, { ...berlin, bankAccount: '021000021 4455', bankIfsc: 'CHASUS33', bankBranch: 'Main Street' }, mockBuyer)
      const plain = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      const india = printed()

      for (const label of ["Company's Bank Details", 'A/c No.  :', 'Branch & BIC  :', 'Branch & IFS Code  :']) expect(none).not.toContain(label)
      expect(none.some(l => l.trim() === '&')).toBe(false)
      for (const label of ['Account holder  :', 'IBAN  :', 'BIC  :', 'DEUTDEFF']) expect(bic).toContain(label)
      for (const label of ['A/c No.  :', "A/c Holder's Name  :", 'Branch & IFS Code  :']) expect(bic).not.toContain(label)
      for (const label of ['Account No.  :', 'Branch & BIC  :', 'Main Street & CHASUS33']) expect(plain).toContain(label)
      expect(plain).not.toContain('IBAN  :')
      expect(india).toContain('A/c No.  :')
      expect(india).toContain("A/c Holder's Name  :")
      expect(india).toContain("Company's Bank Details")
      expect(india).toContain('Branch & IFS Code  :')
      expect(india).toContain('Raipur Main & HDFC0001234')
    })

    it('a paper abroad names the company under the shop name, once; the Indian one names the shop as before', async () => {
      const berlin = { ...mockBusiness, region: DE }
      await generateInvoicePDF({ ...mockOrder, currency: 'EUR' }, mockItems, berlin, mockBuyer)
      const lines = printed()
      expect(lines[lines.indexOf('JEFFI STORES') + 1]).toBe('Jeffi Stores Pvt Ltd')
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF({ ...mockOrder, currency: 'EUR' }, mockItems, { ...berlin, legalName: 'JEFFI Stores ' }, mockBuyer)
      expect(printed()).not.toContain('JEFFI Stores')
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(printed()).not.toContain('Jeffi Stores Pvt Ltd')
    })

    it('an Indian invoice without bank details leaves the block out too, and a missing IFSC leaves no lone &', async () => {
      await generateInvoicePDF(mockOrder, mockItems, { ...mockBusiness, bankName: '', bankAccount: '', bankIfsc: '', bankBranch: '' }, mockBuyer)
      const none = printed()
      for (const label of ["Company's Bank Details", 'Bank Name  :', 'A/c No.  :', 'Branch & IFS Code  :']) expect(none).not.toContain(label)
      expect(none.some(l => l.trim() === '&')).toBe(false)
      vi.mocked(PDFDocument).mockClear()
      await generateInvoicePDF(mockOrder, mockItems, { ...mockBusiness, bankIfsc: '' }, mockBuyer)
      expect(printed()).toContain('Raipur Main')
    })
  })

  describe('an order changed after its invoice was made', () => {
    const printed = () =>
      vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))

    it('says when it was corrected beside the invoice date, in the store zone; an unchanged invoice says nothing new', async () => {
      await generateInvoicePDF(mockOrder, mockItems, mockBusiness, mockBuyer)
      expect(printed().some(l => l.startsWith('Corrected on'))).toBe(false)
      vi.clearAllMocks()
      // 20:00 UTC on 31 Dec is already 1 Jan in India.
      await generateInvoicePDF({ ...mockOrder, corrected_at: '2025-12-31T20:00:00.000Z' }, mockItems, mockBusiness, mockBuyer)
      expect(printed()).toContain('Corrected on 1-Jan-26')
    })
  })
})
