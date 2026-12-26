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
