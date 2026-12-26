import { createRequire } from 'node:module'
import { describe, it, expect, vi, beforeEach } from 'vitest'

// Records what the receipt prints; lib__receipt-pdf.test.ts renders real PDFs.
vi.mock('pdfkit', () => ({
  default: vi.fn().mockImplementation(function () {
    let dataCb: ((c: Buffer) => void) | null = null
    let endCb: (() => void) | null = null
    const doc: Record<string, any> = {
      on: vi.fn((event: string, cb: any) => {
        if (event === 'data') dataCb = cb
        if (event === 'end') endCb = cb
        return doc
      }),
      end: vi.fn(() => {
        dataCb?.(Buffer.from('%PDF-receipt'))
        endCb?.()
      }),
      font: vi.fn(() => doc),
      fontSize: vi.fn(() => doc),
      text: vi.fn(() => doc),
      moveTo: vi.fn(() => doc),
      lineTo: vi.fn(() => doc),
      lineWidth: vi.fn(() => doc),
      dash: vi.fn(() => doc),
      undash: vi.fn(() => doc),
      stroke: vi.fn(() => doc),
      heightOfString: vi.fn(() => 8),
      flushPages: vi.fn(),
      y: 20,
      page: { height: 1000 },
    }
    return doc
  }),
}))

import PDFDocument from 'pdfkit'
import { defaultsForCountry } from '@jeffi/i18n'
import { generateReceiptPDF } from '../../src/lib/receipt-pdf.js'
import type { ReceiptBusinessSettings, ReceiptItem, ReceiptOrder } from '../../src/lib/receipt-pdf.js'

const DE = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
// 20:00 UTC on 31 Dec: still 31 Dec in Berlin, already 1 Jan in India.
const AT = '2026-12-31T20:00:00Z'

const business: ReceiptBusinessSettings = {
  legalName: 'Jeffi Stores Pvt Ltd',
  tradeName: 'Jeffi Stores',
  address: 'Station Road, Raipur',
  phone: '+91 96853 54099',
  gstin: '22AAAAA0000A1Z5',
}
const order: ReceiptOrder = {
  invoice_number: 'CS/26-27/001',
  invoice_date: AT,
  payment_mode: 'Cash',
  customer_name: 'Alice Kumar',
  taxable_amount: 847.46,
  cgst_amount: 76.27,
  sgst_amount: 76.27,
  igst_amount: 0,
  is_igst: false,
  total_amount: 1000,
}
const item: ReceiptItem = {
  product_name: 'Widget A',
  quantity: 2,
  unit_price: 600,
  discount_amount: 200,
  total_price: 1000,
  taxable_amount: 847.46,
  cgst_amount: 76.27,
  sgst_amount: 76.27,
  igst_amount: 0,
  gst_rate: 18,
}

const printed = () =>
  vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any)?.text?.mock.calls ?? []).map((c: any[]) => String(c[0])))

beforeEach(() => vi.clearAllMocks())

describe('generateReceiptPDF payment kind', () => {
  it('names a counter sale payment kind in words, abroad and in India; any other method as it was stored', async () => {
    for (const [mode, word, region] of [['card', 'Card', DE], ['cash', 'Cash', DE], ['upi', 'UPI', undefined], ['upi_qr', 'UPI (QR)', undefined], ['Cash', 'Cash', undefined], ['PayPal', 'PayPal', DE]] as const) {
      vi.clearAllMocks()
      await generateReceiptPDF({ ...order, payment_mode: mode }, [item], { ...business, region })
      expect(printed()).toContain(word)
      if (mode !== word) expect(printed()).not.toContain(mode)
    }
  })
})

describe('generateReceiptPDF lines of several GST rates', () => {
  it("says each line's rate and its HSN code when the receipt holds more than one rate; one rate, nothing new", async () => {
    const rice = { ...item, product_name: 'Rice 5 kg', gst_rate: 5, hsn_code: '1006' }
    const fan = { ...item, product_name: 'Table fan', gst_rate: 18, hsn_code: null }
    await generateReceiptPDF(order, [rice, fan], business)
    expect(printed()).toEqual(expect.arrayContaining(['GST 5%  HSN/SAC 1006', 'GST 18%']))
    vi.clearAllMocks()
    await generateReceiptPDF(order, [rice, { ...fan, gst_rate: 5 }], business)
    expect(printed().some(l => l.startsWith('GST '))).toBe(false)
    // A receipt abroad has no GST lines, whatever the rates.
    vi.clearAllMocks()
    await generateReceiptPDF({ ...order, currency: 'EUR' }, [rice, fan], { ...business, region: DE })
    expect(printed().some(l => l.startsWith('GST '))).toBe(false)
  })
})

describe('generateReceiptPDF abroad, next to the same receipt in India', () => {
  it('prints euros abroad with no GSTIN, tax rows or amount in words, on the store day', async () => {
    const untaxed = { taxable_amount: 1000, cgst_amount: 0, sgst_amount: 0 }
    await generateReceiptPDF(
      { ...order, ...untaxed, currency: 'EUR' },
      [{ ...item, ...untaxed, gst_rate: 0 }],
      { ...business, address: 'Hauptstraße 5, 10115 Berlin', region: DE }
    )
    const abroad = printed()
    vi.mocked(PDFDocument).mockClear()
    await generateReceiptPDF(order, [item], business)
    const india = printed()

    expect(abroad.some(l => l.includes('GSTIN'))).toBe(false)
    expect(india).toContain('GSTIN: 22AAAAA0000A1Z5')
    for (const label of ['Taxable Amount', 'CGST', 'SGST']) {
      expect(abroad).not.toContain(label)
      expect(india).toContain(label)
    }

    expect(abroad).toContain('EUR 1,000.00')
    expect(india).toContain('Rs. 1,000.00')
    // MRP is India's printed price: abroad a discounted line shows its price before the discount.
    expect(abroad).toContain('Price EUR 1,200.00  Disc -EUR 200.00')
    expect(abroad.some(l => l.startsWith('MRP'))).toBe(false)
    expect(india).toContain('MRP Rs. 1,200.00  Disc -Rs. 200.00')

    expect(abroad.some(l => l.startsWith('Amount in words'))).toBe(false)
    expect(india).toContain('Amount in words: One Thousand Rupees Only')

    expect(abroad).toContain('31 Dec 2026')
    expect(india).toContain('01 Jan 2027')

    expect(abroad).toContain('Hauptstraße 5, 10115 Berlin, Germany')
    expect(india).toContain('Station Road, Raipur')
    expect(abroad).toContain('Jeffi Stores Pvt Ltd')
    expect(india).not.toContain('Jeffi Stores Pvt Ltd')
  })

  it('keeps an amount of lakhs on one line in the item rows and the totals', async () => {
    const lakhs = 1234567
    const dear = { ...item, quantity: 1, unit_price: lakhs, total_price: lakhs }
    await generateReceiptPDF({ ...order, taxable_amount: lakhs, total_amount: lakhs }, [dear], business)
    const amounts = vi.mocked(PDFDocument).mock.results
      .flatMap(r => ((r.value as any)?.text?.mock.calls ?? []) as any[][])
      .filter(([text]) => /^(Rs\. )?12,34,567\.00$/.test(String(text)))
    // The real library, past the stand-in above.
    const ruler = new (createRequire(import.meta.url)('pdfkit'))().font('Helvetica').fontSize(7)
    expect(amounts).toHaveLength(4)
    for (const [text, , , options] of amounts) expect(ruler.widthOfString(text)).toBeLessThanOrEqual(options.width)
  })

  it("writes a German receipt's amounts and quantities the German way; the same receipt in English as before", async () => {
    // A receipt is laid out once to measure it and once more to print: both documents wrap their text calls.
    const texts: any[] = []
    const make = vi.mocked(PDFDocument).getMockImplementation() as any
    const patched = function (this: unknown, ...a: unknown[]) {
      const doc = make.apply(this, a)
      doc.widthOfString = vi.fn(() => 10)
      // A receipt in another language is cut to its own height through the page's dictionary.
      doc.page = { ...doc.page, dictionary: { data: {} } }
      texts.push(doc.text)
      return doc
    } as any
    vi.mocked(PDFDocument).mockImplementationOnce(patched).mockImplementationOnce(patched)
    const euro = { ...order, cgst_amount: 0, sgst_amount: 0, currency: 'EUR', total_amount: 1234.5, tax_lines: [{ name: 'VAT', rate: 19, taxable: 1037.39, amount: 197.11 }], prices_include_tax: true }
    const kilos = { ...item, quantity: 2.5, buy_unit: 'kg', unit_price: 493.8, discount_amount: 0, total_price: 1234.5 }
    const boxes = { ...item, quantity: 3, buy_unit: 'box', discount_amount: 0 }
    const shop = { ...business, address: 'Hauptstraße 5, 10115 Berlin', region: DE }
    await generateReceiptPDF({ ...euro, recipient_locale: 'de' }, [kilos, boxes], shop)
    const german = texts.flatMap(t => t.mock.calls as any[][]).map(c => String(c[0]))
    expect(german).toEqual(expect.arrayContaining(['2,5 kg', '493,80', '1.234,50', '1.234,50\u00a0€', '197,11']))
    // The store's country and the units in German too.
    expect(german).toEqual(expect.arrayContaining(['Hauptstraße 5, 10115 Berlin, Deutschland', '3 Karton']))
    expect(german.some(l => /EUR|1,234\.50/.test(l))).toBe(false)
    vi.mocked(PDFDocument).mockClear()
    await generateReceiptPDF(euro, [kilos, boxes], shop)
    expect(printed()).toEqual(expect.arrayContaining(['2.5 kg', '1,234.50', 'EUR 1,234.50', 'Hauptstraße 5, 10115 Berlin, Germany', '3 box']))
  })

  it('names the tax in a German receipt under the total, and adds an American one above it', async () => {
    const lines = () => vi.mocked(PDFDocument).mock.results.flatMap(r => ((r.value as any).text.mock.calls as any[][]).map(c => String(c[0])))
    const none = { cgst_amount: 0, sgst_amount: 0 }
    vi.mocked(PDFDocument).mockClear()
    await generateReceiptPDF({ ...order, ...none, currency: 'EUR', total_amount: 119, tax_lines: [{ name: 'VAT', rate: 19, taxable: 100, amount: 19 }], prices_include_tax: true }, [item], { ...business, taxId: 'DE123456789', region: DE })
    const german = lines()
    expect(german).toContain('Tax ID: DE123456789')
    expect(german.indexOf('Including VAT 19%')).toBeGreaterThan(german.indexOf('TOTAL'))
    vi.mocked(PDFDocument).mockClear()
    await generateReceiptPDF({ ...order, ...none, currency: 'USD', total_amount: 107.25, tax_lines: [{ name: 'Sales tax', rate: 7.25, taxable: 100, amount: 7.25 }], prices_include_tax: false }, [item], { ...business, region: { ...DE, country: 'US', currency: 'USD' } })
    const american = lines()
    expect(american.indexOf('Sales tax 7.25%')).toBeGreaterThan(-1)
    expect(american.indexOf('Sales tax 7.25%')).toBeLessThan(american.indexOf('TOTAL'))
  })
})
