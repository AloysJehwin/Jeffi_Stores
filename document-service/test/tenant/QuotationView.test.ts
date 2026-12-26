import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultsForCountry } from '@jeffi/i18n'
import { docText } from '../../src/lib/doc-text.js'
import QuotationView from '../../src/tenant/views/QuotationView.js'

const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const baseSettings: Record<string, string> = {
  business_trade_name: 'Jeffi Trade',
  business_legal_name: 'Jeffi Legal Pvt Ltd',
  business_gstin: '29ABCDE1234F1Z5',
}

function render(qt: any, items: any[], settings = baseSettings, token = 'q-1') {
  return renderToStaticMarkup(QuotationView({ qt, items, settings, token }) as any)
}

describe('QuotationView', () => {
  it('GST quotation with aggregate columns renders subtotal, CGST/SGST, total, validity and discount col', () => {
    const qt = {
      quote_number: 'Q/1', quote_date: '2026-01-01', valid_until: '2026-02-01', status: 'sent',
      subtotal: 900, cgst_amount: 81, sgst_amount: 81, total_amount: 1062,
      consignee_name: 'Acme', consignee_addr1: 'Addr 1', consignee_addr2: 'Addr 2',
      consignee_city: 'Pune', consignee_state: 'MH', consignee_pincode: '411001',
      consignee_gstin: '27AAAAA0000A1Z5', consignee_phone: '777', consignee_email: 'a@acme.test',
      notes: 'Pay in 30 days',
    }
    const items = [
      { description: 'Service A', hsn_code: '9983', quantity: 2, unit: 'hr', rate: 500, amount: 900, gst_rate: 18, discount_pct: 10 },
    ]
    const html = render(qt, items)
    expect(html).toContain('QUOTATION')
    expect(html).toContain('#Q/1')
    expect(html).toContain('Valid until:')
    // The rows add up: the subtotal is saved after the discount, and prints before it.
    expect([...html.matchAll(/<span>(Discount|CGST|SGST|Total)<\/span><span[^>]*>([^<]+)</g)].map(m => `${m[1]} ${m[2]}`)).toEqual([
      `Discount −₹${inr(100)}`, `CGST ₹${inr(81)}`, `SGST ₹${inr(81)}`, `Total ₹${inr(1062)}`,
    ])
    expect(html).toMatch(/Subtotal<\/span><span[^>]*>₹1,000\.00</)
    expect(html).toContain('Disc%') // discount column header (an item has discount_pct > 0)
    expect(html).toContain('10%')
    expect(html).toContain('Notes')
    expect(html).toContain('Pay in 30 days')
    expect(html).toContain('Acme')
    expect(html).toContain('27AAAAA0000A1Z5')
    expect(html).not.toContain('Draft')
  })

  it('an inter-state quotation shows its tax as IGST, the total the same', () => {
    const qt = {
      quote_number: 'Q/3', quote_date: '2026-01-01', status: 'sent', subtotal: 900, cgst_amount: 0, sgst_amount: 0, igst_amount: 162,
      total_amount: 1062, consignee_name: 'Acme', consignee_state: 'Maharashtra',
    }
    const html = render(qt, [{ description: 'Service A', quantity: 2, unit: 'hr', rate: 450, amount: 900, gst_rate: 18, discount_pct: 0 }])
    expect([...html.matchAll(/<span>(CGST|SGST|IGST|Total)<\/span><span[^>]*>([^<]+)</g)].map(m => `${m[1]} ${m[2]}`)).toEqual([
      `IGST ₹${inr(162)}`, `Total ₹${inr(1062)}`,
    ])
  })

  it("a pack's rate is the pack's, though the piece's is stored", () => {
    const html = render({ quote_number: 'Q/9', quote_date: '2026-01-01', status: 'sent', subtotal: 9000, total_amount: 10620 },
      [{ description: 'Bolt', quantity: 2, unit: 'Box', rate: '100.0000', sold_unit_factor: '50.000000', amount: 9000, gst_rate: 18, discount_pct: 10 }])
    expect(html).toContain(`₹${inr(5000)}`)
    // 2 × 5,000 less 10%.
    expect(html).toContain(`₹${inr(1000)}`)
    expect(html).not.toContain(`₹${inr(100)}`)
  })

  it('no-GST quote (gst_rate 0, no aggregates) hides CGST/SGST and discount column', () => {
    const qt = { quote_number: 'Q/2', quote_date: '2026-03-01', status: 'sent' }
    const items = [
      { description: 'Flat item', quantity: 1, unit: 'pc', rate: 100, amount: 100, gst_rate: 0, discount_pct: 0 },
    ]
    const html = render(qt, items)
    expect(html).not.toContain('>CGST<')
    expect(html).not.toContain('>SGST<')
    expect(html).not.toContain('Disc%')
    expect(html).not.toContain('Valid until:')
    expect(html).not.toContain('Notes')
    // subtotal computed from items when aggregates NULL
    expect(html).toContain(`₹${inr(100)}`)
  })

  it('draft status shows Draft badge; computes GST from items when aggregates NULL', () => {
    const qt = { quote_number: 'Q/3', quote_date: '2026-04-01', status: 'draft', consignee_name: 'X' }
    const items = [
      { description: 'Taxed', quantity: 1, unit: 'pc', rate: 118, amount: 118, gst_rate: 18, discount_pct: 0 },
    ]
    const html = render(qt, items)
    expect(html).toContain('Draft')
    expect(html).toContain('>CGST<')
    expect(html).toContain('>SGST<')
    // taxable base = 118 / 1.18 = 100, cgst = 100*0.18/2 = 9
    expect(html).toContain(`₹${inr(9)}`)
  })

  it('shows discount total line when an item carries discount_pct', () => {
    const qt = { quote_number: 'Q/4', quote_date: '2026-05-01', status: 'sent', subtotal: 100, total_amount: 100 }
    const items = [
      { description: 'D', quantity: 2, unit: 'pc', rate: 100, amount: 100, gst_rate: 0, discount_pct: 10 },
    ]
    const html = render(qt, items)
    // discount line: rate*qty*(pct/100) = 100*2*0.1 = 20
    expect(html).toContain('Discount')
    expect(html).toContain(`₹${inr(20)}`)
  })

  it('renders Buyer block only when buyer differs and buyer_name present', () => {
    const qt = {
      quote_number: 'Q/5', quote_date: '2026-06-01', status: 'sent', consignee_name: 'Consignee Co',
      buyer_same: false, buyer_name: 'Buyer Co', buyer_addr1: 'B1', buyer_addr2: 'B2',
      buyer_city: 'Delhi', buyer_state: 'DL', buyer_pincode: '110001',
      buyer_gstin: '07BBBBB0000B1Z5', buyer_phone: '666', buyer_email: 'b@buyer.test',
    }
    const items = [{ description: 'I', quantity: 1, unit: 'pc', rate: 10, amount: 10, gst_rate: 0, discount_pct: 0 }]
    const html = render(qt, items)
    expect(html).toContain('Buyer')
    expect(html).toContain('Buyer Co')
    expect(html).toContain('07BBBBB0000B1Z5')
  })

  it('hides Buyer block when buyer_same is true', () => {
    const qt = { quote_number: 'Q/6', quote_date: '2026-07-01', status: 'sent', consignee_name: 'C', buyer_same: true, buyer_name: 'Buyer Co' }
    const items = [{ description: 'I', quantity: 1, unit: 'pc', rate: 10, amount: 10, gst_rate: 0, discount_pct: 0 }]
    const html = render(qt, items)
    expect(html).not.toContain('Buyer Co')
  })

  it('renders bank details and legal-name fallback for trade name', () => {
    const qt = { quote_number: 'Q/7', quote_date: '2026-08-01', status: 'sent', consignee_name: 'C' }
    const settings = { business_legal_name: 'Only Legal Ltd', bank_name: 'SBI', bank_account: '9988', bank_ifsc: 'SBIN0', bank_branch: 'Main', bank_holder_name: 'Holder' }
    const items = [{ description: 'I', quantity: 1, unit: 'pc', rate: 10, amount: 10, gst_rate: 0, discount_pct: 0 }]
    const html = render(qt, items, settings)
    expect(html).toContain('Only Legal Ltd')
    expect(html).toContain('Bank Details')
    expect(html).toContain('SBI')
    expect(html).toContain('9988')
  })
})

// Outside India the route hands the page its store's region, as the PDFs get theirs.
const DE = { country: 'DE', ...defaultsForCountry('DE') }
const JP = { country: 'JP', ...defaultsForCountry('JP') }
// GST covers GSTIN, GST%, CGST and SGST.
const INDIAN = ['₹', 'GST', 'HSN', 'IFSC']

const deSettings: Record<string, string> = {
  business_trade_name: 'Jeffi GmbH',
  business_address: 'Friedrichstraße 1, 10117 Berlin',
  business_gstin: '29ABCDE1234F1Z5',
  bank_name: 'Deutsche Bank',
  bank_account: 'DE89370400440532013000',
  bank_ifsc: 'DEUTDEFFXXX',
  bank_holder_name: 'Beispiel GmbH',
}

function renderIn(region: any, qt: any, items: any[], settings = deSettings) {
  return renderToStaticMarkup(QuotationView({ qt, items, settings, token: 'q-1', region }) as any)
}

describe('QuotationView outside India', () => {
  it('names the tax the quoted prices hold', () => {
    const items = [{ description: 'Bench', quantity: 1, unit: 'pcs', rate: 119, amount: 119, gst_rate: 0, discount_pct: 0 }]
    const html = renderIn(DE, { quote_number: 'Q/DE/2', quote_date: '2026-12-10', status: 'sent', currency: 'EUR', subtotal: 119, total_amount: 119, tax_lines: [{ name: 'VAT', rate: 19, taxable: 100, amount: 19 }], prices_include_tax: true }, items, { ...deSettings, business_vat_id: 'DE123456789' })
    expect(html).toContain('Tax ID: DE123456789')
    expect(html).toMatch(/Net amount<\/span><span>€100\.00.*Including VAT 19%<\/span><span>€19\.00/)
  })

  it('in German: the amounts and quantities as the shop writes them there', async () => {
    const text = await docText('de')
    const items = [{ description: 'Bench', quantity: 1.5, unit: 'pcs', rate: 1000, amount: 1500, gst_rate: 0, discount_pct: 12.5 }]
    const html = renderToStaticMarkup(QuotationView({ qt: { quote_number: 'Q/DE/3', quote_date: '2026-12-10', status: 'sent', currency: 'EUR', subtotal: 1500, total_amount: 1500, consignee_name: 'Muster GmbH', consignee_addr1: 'Hauptstraße 3', consignee_city: 'Berlin', consignee_pincode: '10115' }, items, settings: deSettings, token: 'q-1', region: DE, text } as any) as any)
    expect(html).toContain('Friedrichstraße 1, 10117 Berlin, Deutschland')
    expect(html).toContain('>Deutschland<')
    expect(html).toContain('>1,5 Stk.</td>')
    expect(html).toContain('12,5\u00a0%')
    expect(html).toContain('1.500,00\u00a0€')
    expect(html).toContain('1.000,00\u00a0€')
    expect(html).not.toContain('€1,500.00')
  })

  it('a German store: euros, no Indian word, the town line and country, BIC', () => {
    const qt = {
      quote_number: 'Q/DE/1', quote_date: '2026-12-10', status: 'sent', currency: 'EUR',
      subtotal: 1000, cgst_amount: 0, sgst_amount: 0, total_amount: 1000,
      consignee_name: 'Muster GmbH', consignee_addr1: 'Hauptstraße 3', consignee_city: 'Berlin', consignee_pincode: '10115',
      consignee_gstin: 'DE123456789',
    }
    const items = [{ description: 'Service A', hsn_code: '9983', quantity: 2, unit: 'hr', rate: 500, amount: 1000, gst_rate: 0, discount_pct: 0 }]
    const html = renderIn(DE, qt, items)
    expect(html).toContain('Tax ID: DE123456789')
    for (const word of INDIAN) expect(html).not.toContain(word)
    expect(html).toContain('QUOTATION')
    expect(html).toContain('€500.00')
    expect(html).toContain('€1,000.00')
    expect(html).toContain('Friedrichstraße 1, 10117 Berlin, Germany')
    expect(html).toContain('>10115 Berlin<')
    expect(html).toContain('>Germany<')
    for (const word of ['>BIC<', '>IBAN<', '>Account holder<']) expect(html).toContain(word)
    expect(html).not.toContain('A/c Holder')
    expect(html).toContain('10 Dec 2026')
  })

  it('without totals it works tax out from each line, and a rate of 0 gives none', () => {
    const qt = { quote_number: 'Q/DE/2', quote_date: '2026-12-11', status: 'sent', currency: 'EUR', consignee_name: 'C' }
    const items = [
      { description: 'A', quantity: 1, unit: 'pc', rate: 100, amount: 100, gst_rate: 0, discount_pct: 0 },
      { description: 'B', quantity: 1, unit: 'pc', rate: 50.5, amount: 50.5, gst_rate: '0.00', discount_pct: 0 },
    ]
    const html = renderIn(DE, qt, items)
    expect(html).toMatch(/Subtotal<\/span><span class="text-gray-700 font-medium">€150\.50</)
    expect(html).toMatch(/Total<\/span><span>€150\.50</)
    expect(html).not.toContain('GST')
  })

  it('leaves the bank block out without an account number', () => {
    const qt = { quote_number: 'Q/DE/3', quote_date: '2026-12-12', status: 'sent', currency: 'EUR', consignee_name: 'C' }
    const items = [{ description: 'I', quantity: 1, unit: 'pc', rate: 10, amount: 10, gst_rate: 0, discount_pct: 0 }]
    expect(renderIn(DE, qt, items, { ...deSettings, bank_account: '' })).not.toContain('Bank Details')
  })

  it('yen: whole amounts, and quantities grouped as they are', () => {
    const qt = { quote_number: 'Q/JP/1', quote_date: '2026-12-12', status: 'sent', currency: 'JPY', subtotal: 1200, total_amount: 1200, consignee_name: 'C' }
    const html = renderIn(JP, qt, [{ description: 'Tea', quantity: 1200, unit: 'g', rate: 1, amount: 1200, gst_rate: 0, discount_pct: 0 }])
    expect(html).toContain('¥1,200')
    expect(html).not.toContain('1,200.00')
    expect(html).toContain('1,200 g')
  })

  it('an Indian store: the quote day is the DATE column’s own, as the driver hands it over', () => {
    // node-postgres reads a DATE as local midnight of that day, whatever zone the server runs in.
    const qt = { quote_number: 'Q/9', quote_date: new Date(2026, 11, 25), status: 'sent', consignee_name: 'C' }
    const html = render(qt, [{ description: 'I', quantity: 1, unit: 'pc', rate: 10, amount: 10, gst_rate: 18, discount_pct: 0 }])
    expect(html).toContain('25 Dec 2026')
    expect(html).toContain(`₹${inr(10)}`)
    expect(html).toContain('GST%')
  })
})
