import { createRequire } from 'node:module'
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
        dataCb?.(Buffer.from('mock-po-pdf'))
        endCb?.()
      }),
      font: vi.fn().mockReturnThis(),
      fontSize: vi.fn().mockReturnThis(),
      fillColor: vi.fn().mockReturnThis(),
      strokeColor: vi.fn().mockReturnThis(),
      lineWidth: vi.fn().mockReturnThis(),
      text: vi.fn().mockReturnThis(),
      moveDown: vi.fn().mockReturnThis(),
      moveTo: vi.fn().mockReturnThis(),
      lineTo: vi.fn().mockReturnThis(),
      stroke: vi.fn().mockReturnThis(),
      fill: vi.fn().mockReturnThis(),
      rect: vi.fn().mockReturnThis(),
      image: vi.fn().mockReturnThis(),
      opacity: vi.fn().mockReturnThis(),
      addPage: vi.fn().mockReturnThis(),
      switchToPage: vi.fn().mockReturnThis(),
      save: vi.fn().mockReturnThis(),
      restore: vi.fn().mockReturnThis(),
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

import PDFDocument from 'pdfkit'
import { defaultsForCountry } from '@jeffi/i18n'
import { generatePurchaseOrderPDF } from '../src/lib/po-pdf'
import type { POItem, POBusinessSettings } from '../src/lib/po-pdf'

const mockBusiness: POBusinessSettings = {
  legalName: 'Jeffi Stores Pvt Ltd',
  tradeName: 'Jeffi Stores',
  address: 'Station Road, Raipur, CG 492001',
  phone: '+91 96853 54099',
  email: 'jeffistoress@gmail.com',
  gstin: '22AAAAA0000A1Z5',
}

const mockPO = {
  po_number: 'PO-2025-001',
  order_date: '2025-06-01T10:00:00.000Z',
  expected_date: '2025-06-15T10:00:00.000Z',
  notes: null,
  total_amount: 5000,
  supplier_name: 'Acme Supplies',
  contact_name: 'Bob Supplier',
  supplier_address: '789 Industrial Road, Mumbai',
  supplier_gstin: '27AAAAA0000A1Z5',
  supplier_email: 'bob@acme.com',
}

const mockItems: POItem[] = [
  { product_name: 'Bolt Set', variant_name: '10mm', quantity: 100, unit_cost: 25 },
  { product_name: 'Nut Set', variant_name: null, quantity: 100, unit_cost: 25 },
]

describe('po-pdf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('generatePurchaseOrderPDF', () => {
    it('returns a Buffer', async () => {
      const result = await generatePurchaseOrderPDF(mockPO, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('produces non-empty buffer', async () => {
      const result = await generatePurchaseOrderPDF(mockPO, mockItems, mockBusiness)
      expect(result.length).toBeGreaterThan(0)
    })

    it('handles PO without optional fields', async () => {
      const minimalPO = {
        po_number: 'PO-2025-002',
        order_date: '2025-06-01T00:00:00.000Z',
        expected_date: null,
        notes: null,
        total_amount: '1000',
        supplier_name: 'Simple Supplier',
        contact_name: null,
        supplier_address: null,
        supplier_gstin: null,
        supplier_email: null,
      }
      const result = await generatePurchaseOrderPDF(minimalPO, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles PO with notes', async () => {
      const poWithNotes = { ...mockPO, notes: 'Please deliver by end of month.' }
      const result = await generatePurchaseOrderPDF(poWithNotes, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles total_amount as string', async () => {
      const poStrAmount = { ...mockPO, total_amount: '7500.50' }
      const result = await generatePurchaseOrderPDF(poStrAmount, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles single item without variant', async () => {
      const singleItem: POItem[] = [{ product_name: 'Widget', variant_name: null, quantity: 10, unit_cost: 100 }]
      const result = await generatePurchaseOrderPDF(mockPO, singleItem, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('uses tradeName when legalName differs', async () => {
      const business = { ...mockBusiness, tradeName: 'Jeffi Trade Name' }
      const result = await generatePurchaseOrderPDF(mockPO, mockItems, business)
      expect(result).toBeInstanceOf(Buffer)
    })
  })

  describe('a store abroad, next to the same purchase order in India', () => {
    const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const printed = () =>
      vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
    const has = (lines: string[], re: RegExp) => lines.some(l => re.test(l))

    it('prints euros abroad with no GSTIN, and the same order and expected days', async () => {
      const dated = { ...mockPO, order_date: '2026-12-31', expected_date: '2027-01-15' }
      await generatePurchaseOrderPDF({ ...dated, currency: 'EUR' }, mockItems, { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE })
      const abroad = printed()
      vi.mocked(PDFDocument).mockClear()
      await generatePurchaseOrderPDF(dated, mockItems, mockBusiness)
      const india = printed()

      expect(has(abroad, /GSTIN/)).toBe(false)
      expect(abroad).toContain('Phone: +91 96853 54099')
      expect(india).toContain('GSTIN: 22AAAAA0000A1Z5  |  Phone: +91 96853 54099')
      expect(india).toContain('GSTIN: 27AAAAA0000A1Z5')

      expect(abroad).toContain('EUR 25.00')
      expect(abroad).toContain('EUR 2,500.00')
      expect(abroad).toContain('EUR 5,000.00')
      expect(india).toContain('Rs. 25.00')
      expect(india).toContain('Rs. 5,000.00')
      // Helvetica has no rupee sign.
      expect(has([...abroad, ...india], /₹/)).toBe(false)

      for (const lines of [abroad, india]) {
        expect(lines).toContain('31 Dec 2026')
        expect(lines).toContain('15 Jan 2027')
      }

      expect(abroad).toContain('Hauptstraße 5, 10115 Berlin, Germany')
      expect(india).toContain('Station Road, Raipur, CG 492001')
      expect(abroad).toContain('Jeffi Stores Pvt Ltd')
      expect(india).not.toContain('Jeffi Stores Pvt Ltd')
    })

    it("writes a German purchase order's amounts and quantities as the shop there does, and keeps a long total clear of the word for it", async () => {
      let doc: any
      let text: any
      const make = vi.mocked(PDFDocument).getMockImplementation() as any
      vi.mocked(PDFDocument).mockImplementationOnce(function (this: unknown, ...a: unknown[]) {
        doc = make.apply(this, a)
        doc.widthOfString = vi.fn((s: string) => String(s).length * 5)
        text = doc.text
        return doc
      } as any)
      const screws: POItem[] = [
        { product_name: 'Schrauben', variant_name: null, quantity: 1500, unit_cost: 8230.452, base_unit: 'pcs', purchase_unit: 'box', purchase_unit_factor: 100 },
      ]
      await generatePurchaseOrderPDF({ ...mockPO, total_amount: 12345678, currency: 'EUR', recipient_locale: 'de' }, screws, { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE })
      const lines = (text.mock.calls as any[][]).map(c => String(c[0]))
      expect(lines).toEqual(expect.arrayContaining(['1.500 Stück', '8.230,45\u00a0€', '12.345.678,00\u00a0€', '15 Karton (1 Karton = 100 Stück)', 'Hauptstraße 5, 10115 Berlin, Deutschland']))
      expect(has(lines, /EUR/)).toBe(false)
      // Gesamtsumme takes 55 of the box's 124 points: the total's 75 are fitted into the 69 left.
      expect(doc.fontSize.mock.calls.map((c: any[]) => c[0])).toContain(9.2)
      vi.mocked(PDFDocument).mockClear()
    })

    it('prints the pieces, the packs and the HSN of a line, and the tax between the lines and the total', async () => {
      const lines: POItem[] = [
        { product_name: 'Pencil', quantity: 100, unit_cost: 10, total_cost: 1180, tax_rate: 18, hsn_code: '9609', supplier_sku: 'P-1', base_unit: 'box', base_unit_factor: 10, base_unit_dimension: 'count', purchase_unit: 'carton', purchase_unit_factor: 50 },
        { product_name: 'Mug — Blue', variant_name: 'Blue', quantity: 10, unit_cost: 100, total_cost: 1120, tax_rate: 12, hsn_code: null },
      ]
      const order = { ...mockPO, subtotal: 2000, total_amount: 2300 }
      const paper = async (business: POBusinessSettings) => {
        vi.mocked(PDFDocument).mockClear()
        await generatePurchaseOrderPDF(order, lines, business)
        return printed()
      }
      // The supplier stands in Maharashtra (27), the store in Chhattisgarh (22).
      const igst = await paper(mockBusiness)
      expect(igst).toEqual(expect.arrayContaining(['100 pcs', '2 carton (1 carton = 50 pcs)  |  HSN 9609  |  Supplier code: P-1', 'Mug — Blue', '10 pcs', '18%', '12%']))
      expect(igst.slice(igst.indexOf('Subtotal (excl. GST)'))).toEqual(expect.arrayContaining(['Rs. 2,000.00', 'IGST @ 12%', 'Rs. 120.00', 'IGST @ 18%', 'Rs. 180.00', 'Total', 'Rs. 2,300.00']))
      expect(igst).not.toContain('Round off')
      const split = await paper({ ...mockBusiness, gstin: '', stateCode: '27' })
      expect(split).toEqual(expect.arrayContaining(['CGST @ 6%', 'SGST @ 6%', 'Rs. 60.00', 'CGST @ 9%', 'SGST @ 9%', 'Rs. 90.00']))
      // Abroad an order carries no tax: no GST column, no HSN, no subtotal.
      vi.mocked(PDFDocument).mockClear()
      await generatePurchaseOrderPDF({ ...mockPO, currency: 'EUR' }, mockItems.map(i => ({ ...i, hsn_code: '7318' })), { ...mockBusiness, region: DE })
      expect(has(printed(), /GST|HSN|Subtotal|%/)).toBe(false)
    })

    it("prints the supplier's GSTIN below an address of several lines", async () => {
      await generatePurchaseOrderPDF({ ...mockPO, supplier_address: '12 Market Road\nChennai\nTamil Nadu 600001', supplier_gstin: '33ABCDE1234F1Z5' }, mockItems, mockBusiness)
      const calls = (vi.mocked(PDFDocument).mock.results.at(-1)!.value as any).text.mock.calls as any[][]
      const y = (start: string) => calls.find(([text]) => String(text).startsWith(start))![2]
      // The stand-in measures every text 20 high.
      expect(y('GSTIN: 33ABCDE1234F1Z5')).toBe(y('12 Market Road') + 20)
    })

    it('leaves room for a seven-digit amount on one line in either currency', async () => {
      // The real library, past the stand-in above.
      const ruler = new (createRequire(import.meta.url)('pdfkit'))().font('Helvetica').fontSize(9)
      const lathe: POItem[] = [{ product_name: 'Lathe', variant_name: null, quantity: 5, unit_cost: 246900.5 }]
      const order = { ...mockPO, total_amount: 1234502.5 }
      await generatePurchaseOrderPDF({ ...order, currency: 'EUR' }, lathe, { ...mockBusiness, region: DE })
      await generatePurchaseOrderPDF(order, lathe, mockBusiness)
      const amounts = vi.mocked(PDFDocument).mock.results
        .flatMap(r => (r.value as any).text.mock.calls as any[][])
        .filter(([text]) => /^(EUR|Rs\.) [\d,.]+$/.test(String(text)))
      expect(amounts.map(([text]) => text)).toEqual(expect.arrayContaining(['EUR 1,234,502.50', 'Rs. 12,34,502.50']))
      for (const [text, , , options] of amounts) expect(ruler.widthOfString(text)).toBeLessThanOrEqual(options.width)
    })
  })
})
