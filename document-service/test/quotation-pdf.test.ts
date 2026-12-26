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
        dataCb?.(Buffer.from('mock-quotation-pdf'))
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
import { defaultsForCountry, INDIA_REGION } from '@jeffi/i18n'
import { generateQuotationPDF } from '../src/lib/quotation-pdf'
import type { QuotationBusiness, QuotationItem, QuotationData } from '../src/lib/quotation-pdf'

const mockBusiness: QuotationBusiness = {
  gstin: '22AAAAA0000A1Z5',
  legalName: 'Jeffi Stores Pvt Ltd',
  tradeName: 'Jeffi Stores',
  address: 'Station Road, Raipur, CG 492001',
  state: 'Chhattisgarh',
  stateCode: '22',
  phone: '+91 96853 54099',
  email: 'jeffistoress@gmail.com',
  bankName: 'HDFC Bank',
  bankAccount: '12345678901',
  bankIfsc: 'HDFC0001234',
  bankBranch: 'Raipur Main',
}

const mockData: QuotationData = {
  quote_number: 'QT-2025-001',
  quote_date: '2025-06-01T10:00:00.000Z',
  consignee_name: 'Alice Kumar',
  consignee_addr1: '123 Main St',
  consignee_addr2: null,
  consignee_city: 'Raipur',
  consignee_state: 'Chhattisgarh',
  consignee_gstin: null,
  buyer_same: true,
  buyer_name: 'Alice Kumar',
  buyer_addr1: '123 Main St',
  buyer_addr2: null,
  buyer_city: 'Raipur',
  buyer_state: 'Chhattisgarh',
  buyer_gstin: null,
  notes: null,
}

const mockItems: QuotationItem[] = [
  {
    description: 'Widget A',
    hsn_code: '8481',
    gst_rate: 18,
    quantity: 5,
    unit: 'pcs',
    rate: 200,
    discount_pct: 0,
    amount: 1000,
  },
]

describe('quotation-pdf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('generateQuotationPDF', () => {
    it('returns a Buffer', async () => {
      const result = await generateQuotationPDF(mockData, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('produces non-empty buffer', async () => {
      const result = await generateQuotationPDF(mockData, mockItems, mockBusiness)
      expect(result.length).toBeGreaterThan(0)
    })

    it('handles buyer_same = false with separate buyer details', async () => {
      const data: QuotationData = {
        ...mockData,
        buyer_same: false,
        buyer_name: 'Bob Corp',
        buyer_addr1: '456 Corp Ave',
        buyer_addr2: 'Floor 3',
        buyer_city: 'Mumbai',
        buyer_state: 'Maharashtra',
        buyer_gstin: '27BBBBB1111B1Z5',
      }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('prints the PIN after the state and the phone of the consignee and of a separate buyer, as the invoice does', async () => {
      const lines = () =>
        vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
      const data: QuotationData = {
        ...mockData,
        consignee_city: 'Mysuru', consignee_state: 'Karnataka', consignee_pincode: '570001', consignee_phone: '9876543210',
        buyer_same: false, buyer_name: 'Bob Corp', buyer_addr1: '456 Corp Ave', buyer_city: 'Chennai', buyer_state: 'Tamil Nadu',
        buyer_pincode: '600001', buyer_phone: '9123456780', buyer_gstin: '33BBBBB1111B1Z5',
      }
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(lines()).toEqual(expect.arrayContaining(['Mysuru, Karnataka - 570001', 'Chennai, Tamil Nadu - 600001', 'Phone', ': 9876543210', ': 9123456780']))
      // A store without GST keeps the state on the town's line.
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF(data, mockItems, { ...mockBusiness, region: { ...INDIA_REGION, taxRegime: 'none' } as any })
      expect(lines()).toEqual(expect.arrayContaining(['Mysuru, Karnataka - 570001', 'Phone : 9876543210', 'Phone : 9123456780']))
      // Nothing typed, nothing added: the town's line reads as before.
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF(mockData, mockItems, mockBusiness)
      expect(lines()).toContain('Raipur')
      expect(lines()).not.toContain('Phone')
    })

    it('handles consignee with GSTIN', async () => {
      const data: QuotationData = { ...mockData, consignee_gstin: '22CCCCC2222C1Z5' }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles notes when provided', async () => {
      const data: QuotationData = { ...mockData, notes: 'Delivery within 7 business days.' }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles multiple items', async () => {
      const items: QuotationItem[] = [
        ...mockItems,
        {
          description: 'Gadget B',
          hsn_code: null,
          gst_rate: 12,
          quantity: 2,
          unit: 'box',
          rate: 500,
          discount_pct: 5,
          amount: 950,
        },
      ]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles consignee addr2 when provided', async () => {
      const data: QuotationData = {
        ...mockData,
        consignee_addr2: 'Near Railway Station',
      }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with discount', async () => {
      const items: QuotationItem[] = [{ ...mockItems[0], discount_pct: 10, amount: 900 }]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('triggers round-off row when total needs rounding', async () => {
      // gst_rate 18% on amount 100 => cgst = sgst = 9 each, rawTotal = 118, total = 118, roundOff = 0
      // Use an amount that produces a non-integer rawTotal to trigger hasRound
      const items: QuotationItem[] = [{ ...mockItems[0], amount: 101, gst_rate: 18 }]
      // rawTotal = 101 + 101*18/200 + 101*18/200 = 101 + 9.09 + 9.09 = 119.18
      // total = Math.round(119.18) = 119, roundOff = 119 - 119.18 = -0.18 => hasRound = true
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles buyer_same = false with buyer_addr2 null', async () => {
      const data: QuotationData = {
        ...mockData,
        buyer_same: false,
        buyer_name: 'Corp Ltd',
        buyer_addr1: '789 Business Park',
        buyer_addr2: null,
        buyer_city: 'Delhi',
        buyer_state: 'Delhi',
        buyer_gstin: null,
      }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles business without email', async () => {
      const biz = { ...mockBusiness, email: '' }
      const result = await generateQuotationPDF(mockData, mockItems, biz)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('uses state code when consignee state is known', async () => {
      const data: QuotationData = { ...mockData, consignee_state: 'Karnataka' }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('uses empty state code when consignee state is unknown', async () => {
      const data: QuotationData = { ...mockData, consignee_state: 'Atlantis' }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles integer quantity in fmtQty', async () => {
      const items: QuotationItem[] = [{ ...mockItems[0], quantity: 10 }]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles fractional quantity in fmtQty', async () => {
      const items: QuotationItem[] = [{ ...mockItems[0], quantity: 2.5 }]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles item with null hsn_code (falls back to N/A in HSN map)', async () => {
      const items: QuotationItem[] = [{ ...mockItems[0], hsn_code: null }]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles long business address that wraps across lines', async () => {
      const biz: QuotationBusiness = {
        ...mockBusiness,
        address:
          'Very Long Street Name Part One, Very Long Street Name Part Two, Very Long Area Name, Very Long City Name, State Name, PIN 492001',
      }
      const result = await generateQuotationPDF(mockData, mockItems, biz)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles zero total (numberToWords zero path)', async () => {
      const items: QuotationItem[] = [{ ...mockItems[0], amount: 0, gst_rate: 0 }]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles large total triggering crore/lakh/thousand in numberToWords', async () => {
      const items: QuotationItem[] = [{ ...mockItems[0], amount: 15000000, gst_rate: 18 }]
      const result = await generateQuotationPDF(mockData, items, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles many items that may trigger page break', async () => {
      const manyItems: QuotationItem[] = Array.from({ length: 30 }, (_, i) => ({
        description: `Product Item Number ${i + 1} with a reasonably descriptive name`,
        hsn_code: '8481',
        gst_rate: 18,
        quantity: i + 1,
        unit: 'pcs',
        rate: 100,
        discount_pct: 0,
        amount: 100 * (i + 1),
      }))
      const result = await generateQuotationPDF(mockData, manyItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })

    it('handles consignee with address_line2 and GSTIN both set', async () => {
      const data: QuotationData = {
        ...mockData,
        consignee_addr2: 'Block B, Floor 3',
        consignee_gstin: '22AAAAA0000A1Z5',
      }
      const result = await generateQuotationPDF(data, mockItems, mockBusiness)
      expect(result).toBeInstanceOf(Buffer)
    })
  })

  describe('a store abroad, next to the same quotation in India', () => {
    const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const printed = () =>
      vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))
    const has = (lines: string[], re: RegExp) => lines.some(l => re.test(l))

    it('prints euros abroad with no GSTIN, state code, e-way bill, HSN, CGST/SGST or words, and the same quote day', async () => {
      const euro: QuotationData = {
        ...mockData, quote_date: '2026-12-31', currency: 'EUR', consignee_city: 'Munich', consignee_state: 'Bavaria', consignee_pincode: '80331', consignee_gstin: 'DE123456789',
        subtotal: 1000, cgst_amount: 0, sgst_amount: 0, total_amount: 1000,
      }
      await generateQuotationPDF(euro, [{ ...mockItems[0], gst_rate: 0 }], { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE })
      const abroad = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF({ ...mockData, quote_date: '2026-12-31' }, mockItems, mockBusiness)
      const india = printed()

      for (const re of [/GSTIN/, /State Name/, /e-Way Bill/, /HSN\/SAC/, /^(CGST|SGST)$/, /^INR .* Only$/, /in words/]) {
        expect(has(abroad, re)).toBe(false)
      }
      expect(india).toContain('GSTIN/UIN: 22AAAAA0000A1Z5')
      expect(india).toContain('State Name : Chhattisgarh, Code : 22')
      expect(india).toContain('e-Way Bill No.')
      expect(india).toContain('HSN/SAC')
      expect(india).toContain('CGST')
      expect(has(india, /^INR .* Only$/)).toBe(true)

      expect(abroad).toContain('EUR 1,000.00')
      expect(india).toContain('₹ 1,180.00')

      // quote_date is a DATE column: the same day on both, whatever the zone.
      expect(abroad).toContain('31-Dec-2026')
      expect(india).toContain('31-Dec-2026')

      expect(abroad).toContain('Hauptstraße 5, 10115 Berlin, Germany')
      expect(abroad).toContain('80331 Munich, Bavaria')
      expect(abroad).toContain('Tax ID : DE123456789')
      expect(has(abroad, /invoice/i)).toBe(false)
      expect(abroad).toContain('Quotation No.')
      // An Indian quotation is a quotation too: its number, declaration and footer.
      expect(india).toContain('Quotation No.')
      expect(has(india, /invoice/i)).toBe(false)
      expect(india).toContain('Raipur')
    })

    it("heads a German quotation's price column Einzelpreis and keeps its total word clear of the column lines; an English one and an Indian store's read as before", async () => {
      // A paper in another language wraps the text call: each render keeps the mock that records it.
      const render = async (...args: Parameters<typeof generateQuotationPDF>) => {
        let doc: any
        let text: any
        const make = vi.mocked(PDFDocument).getMockImplementation() as any
        vi.mocked(PDFDocument).mockImplementationOnce(function (this: unknown, ...a: unknown[]) {
          doc = make.apply(this, a)
          // Words as wide as they print.
          doc.widthOfString = vi.fn((s: string) => String(s).length * 4)
          text = doc.text
          return doc
        } as any)
        await generateQuotationPDF(...args)
        // Column lines that run down to the table's foot.
        const from = doc.moveTo.mock.calls as number[][]
        const down = (doc.lineTo.mock.calls as number[][]).map((b, i) => [from[i], b]).filter(([a, b]) => a[0] === b[0] && b[1] > a[1])
        const foot = Math.max(...down.map(([, b]) => b[1]))
        return { lines: (text.mock.calls as any[][]).map(c => String(c[0])), full: down.filter(([, b]) => b[1] === foot).length }
      }
      const euro: QuotationData = { ...mockData, currency: 'EUR', subtotal: 1000, cgst_amount: 0, sgst_amount: 0, total_amount: 1000 }
      const line = [{ ...mockItems[0], gst_rate: 0 }]
      const german = await render({ ...euro, recipient_locale: 'de' }, line, { ...mockBusiness, region: DE })
      expect(german.lines).toContain('Einzelpreis')
      expect(german.lines).not.toContain('Satz')
      const english = await render(euro, line, { ...mockBusiness, region: DE })
      expect(english.lines).toContain('Rate')
      // "Gesamtsumme" reaches past the discount column: its line stops above the total row, "Total" leaves it.
      expect(german.full).toBe(english.full - 1)
      // In India the word also heads the tax-rate columns of the HSN summary.
      expect((await render({ ...mockData, recipient_locale: 'de' }, mockItems, mockBusiness)).lines).toContain('Satz')
      vi.mocked(PDFDocument).mockClear()
    })

    it("writes a German quotation's amounts and quantities the German way and its total with its sign; an English one as before", async () => {
      const render = async (...args: Parameters<typeof generateQuotationPDF>) => {
        let text: any
        const make = vi.mocked(PDFDocument).getMockImplementation() as any
        vi.mocked(PDFDocument).mockImplementationOnce(function (this: unknown, ...a: unknown[]) {
          const doc = make.apply(this, a)
          doc.widthOfString = vi.fn((s: string) => String(s).length * 4)
          text = doc.text
          return doc
        } as any)
        await generateQuotationPDF(...args)
        return (text.mock.calls as any[][]).map(c => String(c[0]))
      }
      const euro: QuotationData = { ...mockData, currency: 'EUR', subtotal: 1234.5, cgst_amount: 0, sgst_amount: 0, total_amount: 1234.5 }
      const line = [{ ...mockItems[0], gst_rate: 0, quantity: 1.5, rate: 823, amount: 1234.5, discount_pct: 12.5 }]
      const shop = { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE }
      const german = await render({ ...euro, recipient_locale: 'de' }, line, shop)
      expect(german).toEqual(expect.arrayContaining(['1,500 Stk.', '823,00', '1.234,50', '1.234,50\u00a0€', '12,5\u00a0%']))
      expect(german.some(l => /Deutschland$/.test(l))).toBe(true)
      expect(german.some(l => /EUR|1,234\.50/.test(l))).toBe(false)
      const english = await render(euro, line, shop)
      expect(english).toEqual(expect.arrayContaining(['1.500 pcs', '823.00', '1,234.50', 'EUR 1,234.50', '12.5 %']))
      expect(english.some(l => /Germany$/.test(l))).toBe(true)
      vi.mocked(PDFDocument).mockClear()
    })

    it('names the tax a German quotation holds, and adds an American one above the total', async () => {
      const row = { ...mockData, subtotal: 100, cgst_amount: 0, sgst_amount: 0 }
      await generateQuotationPDF({ ...row, currency: 'EUR', total_amount: 100, tax_lines: [{ name: 'VAT', rate: 19, taxable: 84.03, amount: 15.97 }], prices_include_tax: true }, mockItems, { ...mockBusiness, taxId: 'DE123456789', region: DE })
      expect(printed()).toEqual(expect.arrayContaining(['Tax ID : DE123456789', 'EUR 100.00', 'Net amount', 'VAT 19%', '84.03', '15.97']))
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF({ ...row, currency: 'USD', total_amount: 107.25, tax_lines: [{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: 7.25 }], prices_include_tax: false }, mockItems, { ...mockBusiness, region: { country: 'US', ...defaultsForCountry('US') } })
      const american = printed()
      expect(american.indexOf('Sales tax 7.25%')).toBeLessThan(american.indexOf('Total'))
      expect(american).toContain('USD 107.25')
      expect(has(american, /round/i)).toBe(false)
    })

    it('adds up a quotation without a saved total to the cent abroad and to the rupee in India', async () => {
      const unsaved = { subtotal: 0, cgst_amount: 0, sgst_amount: 0, total_amount: 0 }
      const line = [{ ...mockItems[0], amount: 1234.5, gst_rate: 0 }]
      await generateQuotationPDF({ ...mockData, ...unsaved, currency: 'EUR' }, line, { ...mockBusiness, region: DE })
      const abroad = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF({ ...mockData, ...unsaved }, line, mockBusiness)
      expect(abroad).toContain('EUR 1,234.50')
      expect(printed()).toContain('₹ 1,235.00')
    })

    it('leaves the bank block out abroad without an account and names an IBAN and a BIC, never a lone &; the Indian one reads as before', async () => {
      const euro: QuotationData = { ...mockData, currency: 'EUR', subtotal: 1000, cgst_amount: 0, sgst_amount: 0, total_amount: 1000 }
      const untaxed = [{ ...mockItems[0], gst_rate: 0 }]
      const berlin = { ...mockBusiness, address: 'Hauptstraße 5, 10115 Berlin', region: DE }
      await generateQuotationPDF(euro, untaxed, { ...berlin, bankName: '', bankAccount: '', bankIfsc: '', bankBranch: '' })
      const none = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF(euro, untaxed, { ...berlin, bankName: 'Deutsche Bank', bankAccount: 'DE89370400440532013000', bankIfsc: 'DEUTDEFF', bankBranch: '', holderName: 'Beispiel GmbH' })
      const bic = printed()
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF(mockData, mockItems, mockBusiness)
      const india = printed()

      for (const label of ["Company's Bank Details", 'A/c No.  :', 'Branch & BIC  :', 'Branch & IFS Code  :']) expect(none).not.toContain(label)
      expect(none.some(l => l.trim() === '&')).toBe(false)
      for (const label of ['Account holder  :', 'Beispiel GmbH', 'IBAN  :', 'BIC  :', 'DEUTDEFF', 'Jeffi Stores Pvt Ltd']) expect(bic).toContain(label)
      for (const label of ['A/c No.  :', 'Branch & IFS Code  :']) expect(bic).not.toContain(label)
      for (const label of ["A/c Holder's Name  :", 'Jeffi Stores Pvt Ltd']) expect(india).not.toContain(label)
      expect(india).toContain('A/c No.  :')
      expect(india).toContain("Company's Bank Details")
      expect(india).toContain('Branch & IFS Code  :')
      expect(india).toContain('Raipur Main & HDFC0001234')
    })

    it('an Indian quotation without bank details leaves the block out too, and a missing IFSC leaves no lone &', async () => {
      await generateQuotationPDF(mockData, mockItems, { ...mockBusiness, bankName: '', bankAccount: '', bankIfsc: '', bankBranch: '' })
      const none = printed()
      for (const label of ["Company's Bank Details", 'Bank Name  :', 'A/c No.  :', 'Branch & IFS Code  :']) expect(none).not.toContain(label)
      expect(none.some(l => l.trim() === '&')).toBe(false)
      vi.mocked(PDFDocument).mockClear()
      await generateQuotationPDF(mockData, mockItems, { ...mockBusiness, bankIfsc: '' })
      expect(printed()).toContain('Raipur Main')
    })
  })
})
