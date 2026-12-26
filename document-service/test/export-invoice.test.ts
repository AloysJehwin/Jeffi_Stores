import { vi, describe, it, expect, beforeEach } from 'vitest'

// Everything the paper prints, in order.
const printed = vi.hoisted(() => [] as string[])
vi.mock('pdfkit', () => ({
  default: vi.fn().mockImplementation(function () {
    let data: ((c: Buffer) => void) | null = null
    let end: (() => void) | null = null
    const doc: any = new Proxy({} as any, {
      get: (_, k) => {
        if (k === 'on') return (e: string, cb: any) => (e === 'data' ? (data = cb) : e === 'end' ? (end = cb) : null, doc)
        if (k === 'end') return () => (data?.(Buffer.from('x')), end?.())
        if (k === 'text') return (s: unknown) => (printed.push(String(s)), doc)
        if (k === 'heightOfString') return () => 9
        if (k === 'widthOfString') return () => 40
        if (k === 'page') return { width: 595.28, height: 841.89, margins: { top: 0, bottom: 0, left: 0, right: 0 } }
        if (k === 'y') return 100
        return () => doc
      },
      set: () => true,
    })
    return doc
  }),
}))
vi.mock('../src/lib/powered-by', () => ({ invoicePoweredBy: vi.fn().mockResolvedValue(null) }))

import { renderToStaticMarkup } from 'react-dom/server'
import { generateInvoicePDF, type InvoiceBusinessSettings } from '../src/lib/invoice-pdf'
import { invoiceAddressesOf, invoiceLineOf, invoiceOrderOf } from '../src/lib/invoice-order'
import InvoiceView from '../src/tenant/views/InvoiceView'

const business = { gstin: '33AAAAA0000A1Z5', legalName: 'Acme Traders', tradeName: 'Acme', address: 'Mount Road, Chennai', state: 'Tamil Nadu', stateCode: '33' } as InvoiceBusinessSettings
const settings = { business_trade_name: 'Acme', business_gstin: '33AAAAA0000A1Z5' }

// The rows as the marketplace writer leaves them: 500 for the parcel shared by the lines, each taxed at its own rate.
const items = [
  { id: 'i1', product_name: 'Lathe', hsn_code: '8458', gst_rate: '18.00', quantity: '2', unit_price: '1180.00', total_price: '2360.00', taxable_amount: '2297.71', igst_amount: '413.59' },
  { id: 'i2', product_name: 'Book', hsn_code: '4901', gst_rate: '5.00', quantity: '1', unit_price: '999.00', total_price: '999.00', taxable_amount: '1093.05', igst_amount: '54.65' },
]
const order = {
  source: 'ebay', status: 'shipped', payment_status: 'paid', order_number: 'ORD-9', invoice_number: 'JS/26-27/0042', invoice_date: '2026-12-26T06:00:00.000Z', created_at: '2026-12-26T05:00:00.000Z',
  export_type: 'igst', is_igst: true, total_amount: '3859.00', subtotal: '2890.76', tax_amount: '468.24', taxable_amount: '3390.76', igst_amount: '468.24', shipping_amount: '500.00', discount_amount: '0.00',
  full_name: 'Jo Smith', address_line1: '5 Main St', city: 'New York', state: 'NY', postal_code: '10001', country_code: 'US',
}
const free = {
  order: { ...order, export_type: 'lut', export_lut_no: 'AD290326012345X', tax_amount: '0.00', igst_amount: '0.00', taxable_amount: '3859.00' },
  items: [{ ...items[0], gst_rate: '0.00', taxable_amount: '2711.30', igst_amount: '0.00' }, { ...items[1], gst_rate: '0.00', taxable_amount: '1147.70', igst_amount: '0.00' }],
}

/** The words of the paper. `taxFree` is what its callers say of an order without any tax. */
const paper = async (o: any, rows: any[]) => {
  printed.length = 0
  const { buyer } = invoiceAddressesOf(o)
  await generateInvoicePDF(invoiceOrderOf(o), rows.map(invoiceLineOf), business, buyer, undefined, false, undefined, Number(o.tax_amount) === 0)
  return [...printed]
}
/** The figure printed after a label. */
const after = (words: string[], label: RegExp) => words[words.findIndex(w => label.test(w)) + 1]

describe('the invoice of a sale abroad', () => {
  beforeEach(() => {
    printed.length = 0
  })

  it('with IGST: says so, names the country, and adds up line by line with the delivery charge net of tax', async () => {
    const words = await paper({ ...order, foreign_currency: 'USD', foreign_total: '42.50', exchange_rate: '90.800000' }, items)
    expect(words[0]).toMatch(/^tax invoice$/i)
    expect(words).toContain('SUPPLY MEANT FOR EXPORT ON PAYMENT OF INTEGRATED TAX')
    expect(words).toContain("Place of Supply: 96 Other Countries   |   Country of Destination: United States\nValue in the buyer's currency: USD 42.50 (1 USD = 90.8 INR)")
    expect(words).toContain('Jo Smith\n5 Main St\nNew York, NY 10001\nUnited States')
    // The seller's state alone: the blocks of a buyer abroad have none.
    expect(words.filter(w => /State Name|Place of Supply {2}:/.test(w))).toEqual(['State Name : Tamil Nadu, Code : 33'])
    // 2000 + 951.43 of the goods, 439.33 for the parcel, 468.24 IGST.
    expect(words).toContain('2,000.00')
    expect(words).toContain('951.43')
    expect(words).toContain('2,951.43')
    expect(after(words, /^IGST$/)).toBe('468.24')
    expect(after(words, /^Delivery Charges$/i)).toBe('439.33')
    expect(words.filter(w => /round/i.test(w))).toEqual([])
    expect(words).toContain('Rs. 3,859.00')
    // The tax summary has the parcel's share in the goods' own HSN rows.
    expect(words).toContain('2,297.71')
    expect(words).toContain('1,093.05')
    expect(words).toContain('3,390.76')
  })

  it('under a letter of undertaking: a tax invoice without tax, with the number of the letter and the shipping bill', async () => {
    const o = { ...free.order, export_shipping_bill_no: '1234567', export_shipping_bill_date: '2026-12-28', export_port_code: 'INMAA1' }
    const words = await paper(o, free.items)
    expect(words[0]).toMatch(/^tax invoice$/i)
    expect(words).toContain('SUPPLY MEANT FOR EXPORT UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX')
    expect(words.find(w => w.startsWith('Place of Supply'))).toBe('Place of Supply: 96 Other Countries   |   Country of Destination: United States   |   LUT No: AD290326012345X   |   Shipping Bill: 1234567, 28-Dec-26, INMAA1')
    expect(words).toContain('3,359.00')
    expect(after(words, /^IGST$/)).toBe('0.00')
    expect(after(words, /^Delivery Charges$/i)).toBe('500.00')
    expect(words.filter(w => /round/i.test(w))).toEqual([])
  })

  it('takes a discount off as its own row, net of tax too', async () => {
    const cheaper = [{ ...items[0], taxable_amount: '1800.00', igst_amount: '324.00' }, { ...items[1], taxable_amount: '856.29', igst_amount: '42.81' }]
    const words = await paper({ ...order, total_amount: '3023.10', taxable_amount: '2656.29', igst_amount: '366.81', tax_amount: '366.81', shipping_amount: '0', discount_amount: '335.90' }, cheaper)
    expect(words).toContain('2,951.43')
    expect(words).toContain('-295.14')
    expect(after(words, /^IGST$/)).toBe('366.81')
    expect(words.filter(w => /round|delivery charges/i.test(w))).toEqual([])
  })

  it('leaves the paper of a sale at home as it was', async () => {
    const home = { ...order, export_type: null, city: 'Bengaluru', state: 'Karnataka', postal_code: '560001', country_code: 'IN', taxable_amount: '2951.43', igst_amount: '407.57', tax_amount: '407.57' }
    const words = await paper(home, [{ ...items[0], taxable_amount: '2000', igst_amount: '360' }, { ...items[1], taxable_amount: '951.43', igst_amount: '47.57' }])
    expect(words.filter(w => /EXPORT|96 Other/.test(w))).toEqual([])
    expect(words.filter(w => /^Place of Supply/.test(w))).toEqual(['Place of Supply  : Karnataka', 'Place of Supply  : Karnataka'])
    expect(after(words, /^Delivery Charges$/i)).toBe('500.00')
  })

  it("says the same on the buyer's page", () => {
    const html = (o: any, rows: any[]) => renderToStaticMarkup(InvoiceView({ order: o, items: rows, settings, token: 't' }) as any)
    const taxed = html(order, items)
    for (const s of ['SUPPLY MEANT FOR EXPORT ON PAYMENT OF INTEGRATED TAX', 'Place of Supply: 96 Other Countries', 'Country of Destination: United States', '₹2,951.43', '₹468.24', '₹439.33', '₹3,859.00']) expect(taxed).toContain(s)
    expect(taxed).not.toContain('₹500.00')
    const letter = html(free.order, free.items)
    for (const s of ['WITHOUT PAYMENT OF INTEGRATED TAX', 'LUT No: AD290326012345X', '₹3,359.00', '₹500.00']) expect(letter).toContain(s)
    expect(html({ ...order, export_type: null }, items)).not.toContain('SUPPLY MEANT')
  })
})
