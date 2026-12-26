import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { defaultsForCountry } from '@jeffi/i18n'
import { docText } from '../../src/lib/doc-text.js'
import PurchaseOrderView from '../../src/tenant/views/PurchaseOrderView.js'

const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const baseSettings: Record<string, string> = {
  business_trade_name: 'Jeffi Trade',
  business_legal_name: 'Jeffi Legal Pvt Ltd',
}

function render(po: any, items: any[], grns: any[] = [], settings = baseSettings, token = 'po-1') {
  return renderToStaticMarkup(PurchaseOrderView({ po, items, settings, token, grns }) as any)
}

describe('PurchaseOrderView', () => {
  it('GST PO with exclusive tax renders supplier block, GST line, totals and expected date', () => {
    const po = {
      po_number: 'PO/1', order_date: '2026-01-01', expected_date: '2026-01-15', status: 'sent',
      supplier_name: 'Supplier Co', contact_name: 'Sam', supplier_address: 'Industrial Area',
      supplier_gstin: '29SUPPL0000S1Z5', supplier_email: 's@supplier.test',
      subtotal: 1000, tax_amount: 180, total_amount: 1180, notes: 'Deliver to dock 3',
    }
    const items = [
      {
        product_name: 'Steel', variant_name: 'Grade A', sku: 'STL-A', quantity: 100,
        purchase_unit_factor: 10, purchase_unit: 'box', base_unit: 'kg',
        sell_unit_factor: 1, sell_unit: 'kg', unit_cost: 10, total_cost: 1180, tax_rate: 18, gst_inclusive: false,
      },
    ]
    const html = render(po, items)
    expect(html).toContain('PURCHASE ORDER')
    expect(html).toContain('#PO/1')
    expect(html).toContain('Expected by:')
    expect(html).toContain('Supplier Co')
    expect(html).toContain('Attn: Sam')
    expect(html).toContain('29SUPPL0000S1Z5')
    expect(html).toContain('Steel / Grade A') // variant label
    expect(html).toContain('STL-A')
    // The saved line total holds the tax (po/list.ts): 1180 - 1180/1.18, not 1180*0.18.
    expect(html).toMatch(/CGST @ 9%<\/span><span>₹90\.00<.*SGST @ 9%<\/span><span>₹90\.00</)
    expect(html).toContain(`₹${inr(1000)}`) // subtotal
    expect(html).toContain(`₹${inr(1180)}`) // total
    expect(html).toContain('Notes')
    expect(html).toContain('Deliver to dock 3')
    // purchaseFactor > 1 → conversion note; box count = 100/10 = 10
    expect(html).toContain('1 box =')
    expect(html).not.toContain('Draft')
    expect(html).not.toContain('Receipt History')
  })

  it('a line typed with GST: its unit cost stands without, and its amount says it holds it', () => {
    const po = { po_number: 'PO/2', order_date: '2026-02-01', status: 'draft', supplier_name: 'Inc Co' }
    const items = [
      {
        product_name: 'Plain', quantity: 10, unit_cost: 10, total_cost: 118,
        tax_rate: 18, gst_inclusive: true, base_unit: 'unit', purchase_unit_factor: 1,
      },
    ]
    const html = render(po, items)
    expect(html).toContain('Draft')
    expect(html).toContain(`₹${inr(10)}</td>`)
    expect(html).toMatch(/₹118\.00<div[^>]*>incl\. GST</)
    expect(html.match(/incl\. GST/g)).toHaveLength(1)
    // inclusive gst = 118 - 118/1.18 = 18, half and half
    expect(html).toMatch(/CGST @ 9%<\/span><span>₹9\.00<.*SGST @ 9%<\/span><span>₹9\.00</)
    expect(html).toMatch(/Total<\/span><span>₹118\.00</)
    // no variant → just product name
    expect(html).toContain('Plain')
  })

  it('a supplier in another state: IGST by rate, and what rounding leaves, so the rows add up to the total', () => {
    const po = { po_number: 'PO/8', order_date: '2026-12-26', status: 'sent', supplier_name: 'Sup', supplier_gstin: '33SUPPL0000S1Z5', subtotal: 2355.93, tax_amount: 364.07, total_amount: 2720 }
    const items = [
      { product_name: 'Mug', quantity: 10, unit_cost: 100, total_cost: 1120, tax_rate: 12 },
      { product_name: 'Pencil', quantity: 20, unit_cost: 67.8, total_cost: 1600, tax_rate: 18 },
    ]
    const own = { ...baseSettings, business_gstin: '29ABCDE1234F1Z5' }
    expect(render(po, items, [], own)).toMatch(/₹2,355\.93<.*IGST @ 12%<\/span><span>₹120\.00<.*IGST @ 18%<\/span><span>₹244\.07<.*Total<\/span><span>₹2,720\.00</)
    expect(render(po, items, [], own)).not.toContain('Round off')
    expect(render({ ...po, total_amount: 2720.5 }, items, [], own)).toMatch(/Round off<\/span><span>₹0\.50</)
    // Without a GSTIN the store's state code decides; the supplier's own state splits the tax.
    expect(render(po, items, [], { ...baseSettings, business_state_code: '29' })).toContain('IGST @ 18%')
    expect(render(po, items, [], { ...baseSettings, business_state_code: '33' })).toContain('CGST @ 9%')
  })

  it('calls pieces pieces when the product sells in boxes, in the order and in what arrived', () => {
    const po = { po_number: 'PO/9', order_date: '2026-12-26', status: 'sent', supplier_name: 'Sup', subtotal: 1000, total_amount: 1000 }
    const box = { base_unit: 'box', base_unit_factor: '10.000000', base_unit_dimension: 'count' }
    const cells = (item: any) =>
      [...render(po, [{ id: 7, product_name: 'Pencil', quantity: 100, unit_cost: 10, total_cost: 1000, tax_rate: 0, ...item }], [
        { id: 'g', grn_number: 'G', received_date: '2026-12-26', grn_items: [{ po_item_id: 7, quantity_received: 50, purchase_unit_factor: item.purchase_unit_factor ?? 1 }] },
      ]).matchAll(/([\d,.]+)<span class="ms-1 (?:text-xs text-gray-400|text-gray-400 text-xs)">([^<]+)</g)].map(m => `${m[1]} ${m[2]}`)
    expect(cells(box)).toEqual(['100 pcs', '10 box', '50 pcs'])
    expect(cells({ ...box, purchase_unit: 'carton', purchase_unit_factor: 50 })).toEqual(['2 carton', '10 box', '1 carton'])
    // A measured product keeps its measure, a plain one counts in pieces.
    expect(cells({ base_unit: 'kg', base_unit_factor: 1, base_unit_dimension: 'weight' })).toEqual(['100 kg', '100 kg', '50 kg'])
    expect(cells({})).toEqual(['100 pcs', '100 pcs', '50 pcs'])
  })

  it('names the variant once: the name saved from the form holds it already', () => {
    const po = { po_number: 'PO/10', order_date: '2026-12-26', status: 'sent', supplier_name: 'Sup' }
    const line = { quantity: 1, unit_cost: 10, total_cost: 10, tax_rate: 0 }
    const names = [
      { product_name: 'Mug — Blue', variant_name: 'Blue' },
      { product_name: 'Notebook — Red / Ruled', variant_name: 'Red', sub_variant_name: 'Ruled' },
      { product_name: 'Notebook — Ruled (Red)', variant_name: 'Red', sub_variant_name: 'Ruled' },
      { product_name: 'Red Lamp', variant_name: 'Red' },
      { product_name: 'Notebook', variant_name: 'Red', sub_variant_name: 'Ruled' },
    ]
    const html = render(po, names.map(n => ({ ...line, ...n })))
    expect([...html.matchAll(/leading-snug">([^<]+)</g)].map(m => m[1])).toEqual(['Mug — Blue', 'Notebook — Red / Ruled', 'Notebook — Ruled (Red)', 'Red Lamp / Red', 'Notebook / Red / Ruled'])
  })

  it('no-GST PO hides GST lines and expected date; total falls back to subtotal', () => {
    const po = { po_number: 'PO/3', order_date: '2026-03-01', status: 'sent', supplier_name: 'NoTax Co' }
    const items = [
      { product_name: 'Free', quantity: 5, unit_cost: 20, total_cost: 100, tax_rate: 0, gst_inclusive: false, base_unit: 'unit', purchase_unit_factor: 1 },
    ]
    const html = render(po, items)
    expect(html).not.toContain('GST @')
    expect(html).not.toContain('Expected by:')
    expect(html).toContain(`₹${inr(100)}`) // subtotal == total fallback
    expect(html).not.toContain('Notes')
    expect(html).not.toContain('incl. GST')
  })

  it('renders Receipt History when grns present, matching line items and cost/pu', () => {
    const po = { po_number: 'PO/4', order_date: '2026-04-01', status: 'sent', supplier_name: 'Sup', subtotal: 100, total_amount: 118 }
    const items = [
      { id: 7, product_name: 'Bolt', variant_name: 'M8', quantity: 50, unit_cost: 2, total_cost: 118, tax_rate: 18, gst_inclusive: false, purchase_unit: 'box', purchase_unit_factor: 10, base_unit: 'pc' },
    ]
    const grns = [
      {
        id: 'g1', grn_number: 'GRN/1', received_date: '2026-04-05', notes: 'partial',
        grn_items: [
          { po_item_id: 7, quantity_received: 20, purchase_unit_factor: 10, unit_cost: 2, tax_rate: 18 },
          { po_item_id: 999, quantity_received: 5 }, // unmatched → "Item #N"
        ],
      },
    ]
    const html = render(po, items, grns)
    expect(html).toContain('Receipt History')
    expect(html).toContain('GRN/1')
    expect(html).toContain('partial')
    expect(html).toContain('Bolt / M8') // matched product via productLabel
    expect(html).toContain('Item #') // unmatched fallback
    // recv in purchase units = 20/10 = 2 box; cost/pu = 2*10*1.18 = 23.60
    expect(html).toContain(`₹${inr(23.6)}`)
  })

  it('total_cost absent → lineTotal from qty*unit_cost; falls back to base_unit label', () => {
    const po = { po_number: 'PO/5', order_date: '2026-05-01', status: 'sent', supplier_name: 'Sup' }
    const items = [
      { product_name: 'Calc', quantity: 4, unit_cost: 25, tax_rate: 0, gst_inclusive: false, base_unit: 'unit' },
    ]
    const html = render(po, items)
    expect(html).toContain(`₹${inr(100)}`) // 4*25
  })

  it('renders bank details and legal-name fallback for trade name', () => {
    const po = { po_number: 'PO/6', order_date: '2026-06-01', status: 'sent', supplier_name: 'Sup' }
    const settings = { business_legal_name: 'Only Legal Ltd', bank_name: 'Axis', bank_account: '4455', bank_ifsc: 'UTIB0', bank_branch: 'HQ', bank_holder_name: 'Holder' }
    const items = [{ product_name: 'X', quantity: 1, unit_cost: 10, total_cost: 10, tax_rate: 0, gst_inclusive: false, base_unit: 'unit' }]
    const html = render(po, items, [], settings)
    expect(html).toContain('Only Legal Ltd')
    expect(html).toContain('Bank Details')
    expect(html).toContain('Axis')
    expect(html).toContain('4455')
  })
})

// Outside India the route hands the page its store's region, as the PDFs get theirs.
const DE = { country: 'DE', ...defaultsForCountry('DE') }
const JP = { country: 'JP', ...defaultsForCountry('JP') }
// GST covers GSTIN, GST%, GST @, incl. GST and (excl. GST).
const INDIAN = ['₹', 'GST', 'HSN', 'IFSC', '(incl.)']

const deSettings: Record<string, string> = {
  business_trade_name: 'Jeffi GmbH',
  business_address: 'Friedrichstraße 1, 10115 Berlin',
  business_gstin: '29ABCDE1234F1Z5',
  bank_name: 'Deutsche Bank',
  bank_account: 'DE89370400440532013000',
  bank_ifsc: 'DEUTDEFFXXX',
  bank_holder_name: 'Beispiel GmbH',
}

function renderIn(region: any, po: any, items: any[], grns: any[] = [], settings = deSettings) {
  return renderToStaticMarkup(PurchaseOrderView({ po, items, settings, token: 'po-1', grns, region }) as any)
}

describe('PurchaseOrderView outside India', () => {
  const po = {
    po_number: 'PO/DE/1', order_date: '2026-12-10', expected_date: '2026-12-20', status: 'sent', currency: 'EUR',
    supplier_name: 'Lieferant AG', supplier_address: 'Industriestraße 9, 80331 München', supplier_gstin: '29SUPPL0000S1Z5',
    subtotal: 3000, tax_amount: 0, total_amount: 3000,
  }
  const items = [
    { id: 1, product_name: 'Screws', quantity: 1500, unit_cost: 2, total_cost: 3000, tax_rate: 0, gst_inclusive: true, base_unit: 'pc', purchase_unit_factor: 1 },
  ]

  it('in German: the amounts and quantities as the shop writes them there', async () => {
    const text = await docText('de')
    const html = renderToStaticMarkup(PurchaseOrderView({ po, items, settings: deSettings, token: 'po-1', grns: [], region: DE, text } as any) as any)
    expect(html).toContain('2,00\u00a0€')
    expect(html).toContain('3.000,00\u00a0€')
    expect(html).toMatch(/>1\.500<span[^>]*>Stück<\/span>/)
    expect(html).toContain('Friedrichstraße 1, 10115 Berlin, Deutschland')
    expect(html).not.toContain('€3,000.00')
  })

  it('a German store: euros, no Indian word, the seller address with its country, BIC', () => {
    const html = renderIn(DE, po, items)
    for (const word of INDIAN) expect(html).not.toContain(word)
    expect(html).toContain('€2.00')
    expect(html).toContain('€3,000.00')
    expect(html).toContain('>Subtotal<')
    expect(html).toContain('Friedrichstraße 1, 10115 Berlin, Germany')
    // A supplier has no country column: its address prints as typed.
    expect(html).toContain('Industriestraße 9, 80331 München<')
    for (const word of ['>BIC<', '>IBAN<', '>Account holder<']) expect(html).toContain(word)
    expect(html).not.toContain('A/c Holder')
    expect(html).toContain('10 Dec 2026')
    expect(html).toContain('1,500')
  })

  it('a line taxed abroad keeps its tax row, in plain words, so the rows still add up', () => {
    const taxed = { ...po, subtotal: 1000, tax_amount: 190, total_amount: 1190 }
    const html = renderIn(DE, taxed, [
      { id: 1, product_name: 'Lamp', quantity: 100, unit_cost: 10, total_cost: 1190, tax_rate: 19, gst_inclusive: true, base_unit: 'pc', purchase_unit_factor: 1 },
    ])
    expect(html).not.toContain('GST')
    expect(html).toMatch(/Subtotal<\/span><span class="text-gray-700 font-medium">€1,000\.00</)
    expect(html).toMatch(/Tax @ 19%<\/span><span>€190\.00</)
    expect(html).toMatch(/Total<\/span><span>€1,190\.00</)
  })

  it('leaves the bank block out without an account number', () => {
    expect(renderIn(DE, po, items, [], { ...deSettings, bank_account: '' })).not.toContain('Bank Details')
  })

  it('yen: whole amounts, the receipt history too', () => {
    const yen = { ...po, currency: 'JPY', subtotal: 1200, total_amount: 1200 }
    const lines = [{ id: 7, product_name: 'Tea', quantity: 1200, unit_cost: 1, total_cost: 1200, tax_rate: 0, gst_inclusive: true, base_unit: 'g', purchase_unit_factor: 1 }]
    const grns = [{ id: 'g1', grn_number: 'GRN/1', received_date: '2026-12-15', grn_items: [{ po_item_id: 7, quantity_received: 1200, purchase_unit_factor: 1, unit_cost: 1, tax_rate: 0 }] }]
    const html = renderIn(JP, yen, lines, grns)
    expect(html).toContain('¥1,200')
    expect(html).not.toContain('1,200.00')
    expect(html).toContain('@ ¥1/g')
  })

  it('an Indian store: order and receipt days are the DATE columns’ own, as the driver hands them over', () => {
    // node-postgres reads a DATE as local midnight of that day, whatever zone the server runs in.
    const html = render(
      { po_number: 'PO/9', order_date: new Date(2026, 11, 25), status: 'sent', supplier_name: 'Sup' },
      [{ id: 7, product_name: 'X', quantity: 1, unit_cost: 10, total_cost: 10, tax_rate: 0, gst_inclusive: false, base_unit: 'unit' }],
      [{ id: 'g1', grn_number: 'GRN/9', received_date: new Date(2026, 11, 26), grn_items: [] }]
    )
    expect(html).toContain('25 Dec 2026')
    expect(html).toContain('26 Dec 2026')
    expect(html).toContain(`₹${inr(10)}`)
    expect(html).toContain('Subtotal (excl. GST)')
  })
})
