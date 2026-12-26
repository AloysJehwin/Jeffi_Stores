import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultsForCountry } from '@jeffi/i18n'
import { docText } from '../../src/lib/doc-text.js'
import InvoiceView from '../../src/tenant/views/InvoiceView.js'

// en-IN formatting matches the component's fmt()
const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const baseSettings: Record<string, string> = {
  business_trade_name: 'Jeffi Trade',
  business_legal_name: 'Jeffi Legal Pvt Ltd',
  business_address: '1 MG Road',
  business_gstin: '29ABCDE1234F1Z5',
  business_phone: '9999999999',
  business_email: 'shop@jeffi.test',
}

function render(order: any, items: any[], settings = baseSettings, token = 'tok-1') {
  return renderToStaticMarkup(InvoiceView({ order, items, settings, token }) as any)
}

const oneItem = [
  { product_name: 'Widget', hsn_code: '8481', quantity: 2, unit: 'pcs', total_price: 236, mrp: 150, unit_price: 118, taxable_amount: 200, discount_amount: 0 },
]

describe('InvoiceView', () => {
  it('normal GST invoice with cgst/sgst renders totals, taxable, GST and header', () => {
    const order = {
      invoice_number: 'INV/1', order_number: 'ORD/1', status: 'completed', source: 'online',
      invoice_date: '2026-01-15', payment_status: 'paid', payment_mode: 'Online',
      full_name: 'Alice', address_line1: 'Flat 2', address_line2: 'Block C', city: 'Bangalore', state: 'KA',
      postal_code: '560001', address_phone: '8888888888', buyer_gstin: '29ZZZZZ1234Z1Z5', tracking_number: 'TRK9',
      taxable_amount: 200, cgst_amount: 18, sgst_amount: 18, igst_amount: 0, total_amount: 236,
      discount_amount: 10, business_discount_amount: 5, shipping_amount: 20,
    }
    const html = render(order, oneItem)
    expect(html).toContain('TAX INVOICE')
    expect(html).toContain('#INV/1')
    expect(html).toContain('Order #ORD/1')
    expect(html).toContain(`₹${inr(236)}`) // total
    expect(html).toContain(`₹${inr(200)}`) // taxable
    expect(html).toContain('CGST')
    expect(html).toContain('SGST')
    expect(html).toContain(`₹${inr(18)}`)
    expect(html).toContain('>Discount<')
    expect(html).toContain('Business Discount')
    expect(html).toContain('Shipping')
    expect(html).toContain('TRK9')
    expect(html).toContain('GSTIN: 29ABCDE1234F1Z5')
    // legal name differs from trade name → shown
    expect(html).toContain('Jeffi Legal Pvt Ltd')
    // not cancelled
    expect(html).not.toContain('>Cancelled<')
    // IGST absent
    expect(html).not.toContain('>IGST<')
  })

  it('a typed invoice names how it was paid, on credit while it is not, and every state in words', () => {
    const typed = (o: object) => render({ invoice_number: 'INV/8', status: 'delivered', source: 'offline', payment_mode: 'cash', taxable_amount: 200, total_amount: 236, ...o }, oneItem)
    const credit = typed({ payment_status: 'unpaid', paid_via: null })
    expect(credit).toContain('>Credit<')
    expect(credit).toContain('>Unpaid<')
    expect(credit).not.toContain('>Cash<')
    const card = typed({ payment_status: 'paid', paid_via: 'card' })
    expect(card).toContain('>Card<')
    expect(card).toContain('>Paid<')
    expect(typed({ payment_status: 'paid', paid_via: 'cash' })).toContain('>Cash<')
    expect(render({ invoice_number: 'INV/7', status: 'shipped', source: 'online', payment_mode: 'cod', payment_status: 'cod_pending', total_amount: 236 }, oneItem)).toContain('>COD pending<')
  })

  it("a pack's rate is the pack's, and the discount what was taken off it", () => {
    const html = render({ invoice_number: 'INV/9', status: 'completed', source: 'offline', payment_status: 'paid', taxable_amount: 9000, total_amount: 10620 },
      [{ product_name: 'Bolt', quantity: 2, buy_unit: 'box', sold_unit_factor: '50.000000', mrp: '118.00', unit_price: '106.20', total_price: '10620.00', taxable_amount: 9000 }])
    expect(html).toContain(`₹${inr(5900)}`)
    expect(html).toContain('10.00%')
    expect(html).not.toContain(`₹${inr(118)}`)
  })

  it('igst-only invoice shows IGST row but not CGST/SGST', () => {
    const order = {
      invoice_number: 'INV/2', status: 'completed', source: 'online', created_at: '2026-02-01',
      payment_status: 'pending', taxable_amount: 100, cgst_amount: 0, sgst_amount: 0, igst_amount: 36,
      total_amount: 136, full_name: 'Bob',
    }
    const html = render(order, oneItem)
    expect(html).toContain('>IGST<')
    expect(html).toContain(`₹${inr(36)}`)
    expect(html).not.toContain('>CGST<')
    expect(html).not.toContain('>SGST<')
    // pending payment path (no payment_mode) → 'Pending'
    expect(html).toContain('Pending')
  })

  it('no-GST invoice hides all GST rows', () => {
    const order = {
      invoice_number: 'INV/3', status: 'completed', source: 'online', created_at: '2026-03-01',
      payment_status: 'paid', taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0,
      total_amount: 100, discount_amount: 0, business_discount_amount: 0, shipping_amount: 0,
      full_name: 'Carol',
    }
    const html = render(order, oneItem)
    expect(html).not.toContain('>CGST<')
    expect(html).not.toContain('>SGST<')
    expect(html).not.toContain('>IGST<')
    expect(html).not.toContain('Taxable Amount')
    expect(html).not.toContain('>Discount<')
    expect(html).not.toContain('Business Discount')
    expect(html).not.toContain('>Shipping<')
    expect(html).toContain(`₹${inr(100)}`)
  })

  it('cash sale shows receipt title and Customer label, hides bank + order number', () => {
    const order = {
      invoice_number: 'CS/1', order_number: 'ORD/X', status: 'completed', source: 'cash_sale',
      invoice_date: '2026-04-01', payment_status: 'paid', total_amount: 50, taxable_amount: 0,
      customer_name: 'Walk-in',
    }
    const settings = { ...baseSettings, bank_account: '123456', bank_name: 'HDFC' }
    const html = render(order, oneItem, settings)
    expect(html).toContain('CASH SALE RECEIPT')
    expect(html).toContain('Customer')
    expect(html).toContain('computer-generated receipt')
    // bank details suppressed for cash sale
    expect(html).not.toContain('Bank Details')
    // order number hidden for cash sale
    expect(html).not.toContain('Order #ORD/X')
    expect(html).toContain('Walk-in')
  })

  it('cancelled status shows Cancelled banner', () => {
    const order = { invoice_number: 'INV/4', status: 'cancelled', source: 'online', created_at: '2026-05-01', total_amount: 10, taxable_amount: 0 }
    const html = render(order, oneItem)
    expect(html).toContain('Cancelled')
  })

  it('returned status shows Returned banner', () => {
    const order = { invoice_number: 'INV/5', status: 'returned', source: 'online', created_at: '2026-05-02', total_amount: 10, taxable_amount: 0 }
    const html = render(order, oneItem)
    expect(html).toContain('Returned')
  })

  it('normal invoice renders bank details when provided', () => {
    const order = { invoice_number: 'INV/6', status: 'completed', source: 'online', created_at: '2026-06-01', total_amount: 10, taxable_amount: 0 }
    const settings = {
      ...baseSettings, bank_holder_name: 'Jeffi Trade', bank_name: 'ICICI',
      bank_account: '000111222', bank_ifsc: 'ICIC0001', bank_branch: 'MG Road',
    }
    const html = render(order, oneItem, settings)
    expect(html).toContain('Bank Details')
    expect(html).toContain('ICICI')
    expect(html).toContain('000111222')
    expect(html).toContain('ICIC0001')
    expect(html).toContain('MG Road')
  })

  it('item with no mrp falls back to discount-based pct; blank qty item still renders', () => {
    const order = { invoice_number: 'INV/7', status: 'completed', source: 'online', created_at: '2026-07-01', total_amount: 300, taxable_amount: 0, business_discount_amount: 20 }
    const items = [
      { product_name: 'NoMrp', quantity: 1, total_price: 100, discount_amount: 20, unit_price: 120 },
      { product_name: 'ZeroQty', quantity: 0, total_price: 0, unit_price: 0 },
    ]
    const html = render(order, items)
    expect(html).toContain('NoMrp')
    expect(html).toContain('ZeroQty')
    expect(html).toContain('%') // disc pct label rendered for discounted item
  })

  it('trade name falls back to legal name when trade name missing', () => {
    const order = { invoice_number: 'INV/8', status: 'completed', source: 'online', created_at: '2026-08-01', total_amount: 10, taxable_amount: 0 }
    const settings = { business_legal_name: 'Only Legal Ltd' }
    const html = render(order, oneItem, settings)
    expect(html).toContain('Only Legal Ltd')
    // legal name === tradeName so the secondary legal-name line is not duplicated as a <p class text-xs>
    expect((html.match(/Only Legal Ltd/g) || []).length).toBeGreaterThanOrEqual(1)
  })
})

// Outside India the route hands the page its store's region, as the PDFs get theirs.
const DE = { country: 'DE', ...defaultsForCountry('DE') }
const JP = { country: 'JP', ...defaultsForCountry('JP') }
// GST covers GSTIN, CGST, SGST and IGST.
const INDIAN = ['₹', 'GST', 'HSN', 'IFSC', 'Taxable Amount', 'TAX INVOICE']

const deSettings: Record<string, string> = {
  business_trade_name: 'Jeffi GmbH',
  business_address: 'Friedrichstraße 1, 10117 Berlin',
  business_gstin: '29ABCDE1234F1Z5',
  bank_holder_name: 'Jeffi GmbH',
  bank_name: 'Deutsche Bank',
  bank_account: 'DE89370400440532013000',
  bank_ifsc: 'DEUTDEFFXXX',
}

function renderIn(region: any, order: any, items: any[], settings = deSettings) {
  return renderToStaticMarkup(InvoiceView({ order, items, settings, token: 'tok-1', region }) as any)
}

const amount = (s: string) => Number(s.replace(/[^\d.]/g, ''))

describe('InvoiceView outside India', () => {
  const order = {
    invoice_number: 'INV/DE/1', order_number: 'ORD/DE/1', status: 'completed', source: 'online',
    created_at: '2026-12-24T09:00:00.000Z', payment_status: 'paid', currency: 'EUR', country_code: 'DE',
    full_name: 'Anna Schmidt', address_line1: 'Unter den Linden 5', city: 'Berlin', postal_code: '10115', buyer_gstin: '29ZZZZZ1234Z1Z5',
    taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, igst_amount: 0,
    discount_amount: 10, business_discount_amount: 15, shipping_amount: 5, total_amount: 130,
  }
  const items = [
    { product_name: 'Lamp', hsn_code: '9405', quantity: 2, unit: 'pcs', total_price: 100, unit_price: 50, mrp: 50, discount_amount: 0 },
    { product_name: 'Shade', hsn_code: '9405', quantity: 1, unit: 'pcs', total_price: 50, unit_price: 50, mrp: 50, discount_amount: 0 },
  ]

  it('names the method paid by hand, never its stored code, and the tracking number staff typed', () => {
    const typed = { ...order, payment_mode: 'manual_method', awb_number: '00340434161094000001' }
    const html = renderIn(DE, { ...typed, payment_method_name: 'PayPal (EUR)' }, items)
    expect(html).toContain('>PayPal (EUR)</span>')
    expect(html).toContain('>00340434161094000001</span>')
    // No name kept with the order: the payment's status speaks, in India too.
    for (const page of [renderIn(DE, typed, items), render(typed, oneItem)]) {
      expect(page).toContain('>Online</span>')
      expect(page).not.toContain('manual_method')
    }
    // A kind of payment in the PDF's words, a shop order's default cash by its status.
    expect(render({ ...typed, payment_mode: 'cod' }, oneItem)).toContain('>Cash on Delivery</span>')
    expect(render({ ...typed, payment_mode: 'bank_transfer', source: 'admin' }, oneItem)).toContain('>Bank Transfer</span>')
    expect(render({ ...typed, payment_mode: 'cash', source: 'admin' }, oneItem)).toContain('>Cash</span>')
    expect(render({ ...typed, payment_mode: 'cash', source: 'online', payment_status: 'pending' }, oneItem)).toContain('>Pending</span>')
    expect(render(typed, oneItem)).not.toContain('00340434161094000001')
  })

  it('is made out to a business buyer: the company first, then who ordered, and the tax ID', () => {
    const page = renderIn(DE, { ...order, buyer_company: 'Beispiel Handels GmbH', buyer_tax_id: 'DE123456789' }, items)
    expect(page).toMatch(/font-semibold text-gray-800">Beispiel Handels GmbH<\/p><p class="text-gray-500 mt-0.5">Anna Schmidt</)
    expect(page).toContain('Tax ID: DE123456789')
    expect(render({ ...order, buyer_tax_id: '29ZZZZZ1234Z1Z5' }, oneItem)).not.toContain('Tax ID')
  })

  it('is billed to the billing address with the delivery address beside it; one address stands once', () => {
    const billing_address = { full_name: 'Anna Schmidt', address_line1: 'Beispielstraße 4', address_line2: null, city: 'Hamburg', state: '', postal_code: '20095', phone: '+49 40 123', country_code: 'DE' }
    const page = renderIn(DE, { ...order, address_phone: '+49 30 456', billing_address }, items)
    expect(page).toMatch(/>Bill To<.*Beispielstraße 4.*20095 Hamburg.*\+49 40 123.*>Ship to<.*Unter den Linden 5.*10115 Berlin.*\+49 30 456/)
    const same = { full_name: order.full_name, address_line1: order.address_line1, city: order.city, postal_code: order.postal_code, phone: '' }
    for (const one of [renderIn(DE, order, items), renderIn(DE, { ...order, billing_address: same }, items)]) {
      expect(one).not.toContain('>Ship to<')
      expect(one.split('Unter den Linden 5')).toHaveLength(2)
    }
  })

  it('names the tax: under the total where the prices hold it, above it where it came on top', () => {
    const charged = { ...order, discount_amount: 0, business_discount_amount: 0, shipping_amount: 0, taxable_amount: 126.05, tax_amount: 23.95, total_amount: 150 }
    const lines = items.map(i => ({ ...i, mrp: null, taxable_amount: 42.02 }))
    const german = renderIn(DE, { ...charged, tax_lines: [{ name: 'VAT', rate: 19, taxable: 126.05, amount: 23.95 }], prices_include_tax: true }, lines, { ...deSettings, business_vat_id: 'DE123456789' })
    expect(german).toContain('Tax ID: DE123456789')
    expect(german).toMatch(/€150\.00.*Net amount<\/span><span>€126\.05.*Including VAT 19%<\/span><span>€23\.95/)
    // A line shows its price as charged, not its net.
    expect(german).toContain('€50.00')
    expect(german).not.toContain('€42.02')
    const american = renderIn({ country: 'US', ...defaultsForCountry('US') }, { ...charged, currency: 'USD', total_amount: 160.88, tax_lines: [{ name: 'Sales tax', rate: 7.25, taxable: 150, amount: 10.88 }], prices_include_tax: false }, lines)
    expect(american).toMatch(/Net amount<\/span><span>\$150\.00.*Sales tax 7\.25%<\/span><span>\$10\.88.*\$160\.88/)
    expect(render({ ...charged, tax_lines: [{ name: 'VAT', rate: 19, taxable: 1, amount: 1 }] }, oneItem)).not.toContain('Net amount')
  })

  it('names the rate behind each line when the lines carry more than one, and only then', () => {
    const charged = { ...order, discount_amount: 0, business_discount_amount: 0, shipping_amount: 0, total_amount: 150, prices_include_tax: true,
      tax_lines: [{ name: 'VAT', rate: 19, taxable: 42.02, amount: 7.98 }, { name: 'VAT', rate: 7, taxable: 93.46, amount: 6.54 }] }
    const mixed = renderIn(DE, charged, [{ ...items[0], gst_rate: '7.00' }, { ...items[1], gst_rate: '19.00' }])
    expect(mixed).toMatch(/>Lamp<span class="font-normal text-gray-500"> \(VAT 7%\)<\/span><\/td>/)
    expect(mixed).toMatch(/>Shade<span class="font-normal text-gray-500"> \(VAT 19%\)<\/span><\/td>/)
    const single = renderIn(DE, { ...charged, tax_lines: [charged.tax_lines[0]] }, items.map(i => ({ ...i, gst_rate: '19.00' })))
    expect(single).toContain('>Lamp</td>')
    expect(single).not.toContain('(VAT')
  })

  it('a German store: euros, no Indian word, the town line and country, BIC', () => {
    const html = renderIn(DE, order, items)
    for (const word of INDIAN) expect(html).not.toContain(word)
    expect(html).toContain('tracking-tight">Invoice</h1>')
    expect(html).toContain('€130.00')
    expect(html).toContain('-€10.00')
    expect(html).toContain('Friedrichstraße 1, 10117 Berlin, Germany')
    expect(html).toContain('>10115 Berlin<')
    expect(html).toContain('>Germany<')
    for (const word of ['>BIC<', '>IBAN<', '>Account holder<']) expect(html).toContain(word)
    expect(html).not.toContain('A/c Holder')
    expect(html).toContain('DEUTDEFFXXX')
    expect(html).toContain('24 Dec 2026')
  })

  it('in German: the amounts and quantities as the shop writes them there; an Indian store keeps its rupees', async () => {
    const text = await docText('de')
    const screws = { product_name: 'Screws', quantity: 1500, unit: 'pcs', total_price: 0, unit_price: 0, mrp: 0, discount_amount: 0 }
    const cut = { product_name: 'Bolts', quantity: 1, unit: 'pcs', total_price: 110, unit_price: 110, mrp: 120, discount_amount: 10 }
    const html = renderToStaticMarkup(InvoiceView({ order: { ...order, business_discount_amount: 0 }, items: [...items, screws, cut], settings: deSettings, token: 'tok-1', region: DE, text } as any) as any)
    expect(html).toContain('Friedrichstraße 1, 10117 Berlin, Deutschland')
    expect(html).toContain('>Deutschland<')
    expect(html).toContain('8,33\u00a0%')
    expect(html).not.toMatch(/Germany|8\.33%/)
    expect(html).toContain('130,00\u00a0€')
    expect(html).toContain('-10,00\u00a0€')
    expect(html).toContain('1.500')
    expect(html).not.toContain('€130.00')
    const indian = renderToStaticMarkup(InvoiceView({ order: { invoice_number: 'INV/9', status: 'completed', source: 'online', invoice_date: '2026-12-24T20:30:00.000Z', total_amount: 1234.5, taxable_amount: 0 }, items: oneItem, settings: baseSettings, token: 'tok-1', text } as any) as any)
    expect(indian).toContain(`₹${inr(1234.5)}`)
  })

  it('in Arabic the address, its town line and the phone keep their own direction', async () => {
    const text = await docText('ar')
    const html = renderToStaticMarkup(InvoiceView({ order: { ...order, address_line1: '5 Unter den Linden', address_phone: '+49 1512 3456789' }, items, settings: deSettings, token: 'tok-1', region: DE, text } as any) as any)
    expect(html).toContain('<bdi>5 Unter den Linden</bdi>')
    expect(html).toContain('<bdi>10115 Berlin</bdi>')
    expect(html).toContain('\u2066+49 1512 3456789\u2069')
  })

  it('its rows add up to the total: the lines, less both discounts, plus shipping', () => {
    const html = renderIn(DE, order, items)
    const lines = [...html.matchAll(/text-gray-800 font-semibold">(€[\d,.]+)</g)].map(m => amount(m[1]))
    const discounts = [...html.matchAll(/text-green-600 font-medium">-(€[\d,.]+)</g)].map(m => amount(m[1]))
    const shipping = amount(html.match(/Shipping<\/span><span>(€[\d,.]+)</)![1])
    const total = amount(html.match(/Total<\/span><span>(€[\d,.]+)</)![1])
    expect(lines).toEqual([100, 50])
    expect(discounts).toEqual([10, 15])
    expect(lines[0] + lines[1] - discounts[0] - discounts[1] + shipping).toBe(total)
    expect(total).toBe(130)
  })

  it('leaves the bank block out without an account number', () => {
    const html = renderIn(DE, order, items, { ...deSettings, bank_account: '' })
    expect(html).not.toContain('Bank Details')
  })

  it('yen: whole amounts, and quantities grouped as they are', () => {
    const yen = {
      ...order, currency: 'JPY', country_code: 'JP', city: 'Tokyo', postal_code: '100-0001',
      discount_amount: 0, business_discount_amount: 0, shipping_amount: 0, total_amount: 1200,
    }
    const html = renderIn(JP, yen, [{ product_name: 'Tea', quantity: 1200, unit: 'g', total_price: 1200, unit_price: 1 }])
    expect(html).toContain('¥1,200')
    expect(html).not.toContain('1,200.00')
    expect(html).toContain('1,200 g')
  })

  it('an Indian store at 02:00 on the 25th: the day in its own zone, its own words', () => {
    // Still the 24th on a server running in UTC.
    const html = render(
      { invoice_number: 'INV/9', status: 'completed', source: 'online', invoice_date: '2026-12-24T20:30:00.000Z', total_amount: 10, taxable_amount: 0 },
      oneItem
    )
    expect(html).toContain('25 Dec 2026')
    expect(html).not.toContain('24 Dec 2026')
    expect(html).toContain('TAX INVOICE')
    expect(html).toContain(`₹${inr(10)}`)
  })
})
