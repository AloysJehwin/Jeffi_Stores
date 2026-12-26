import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/catalog/site-controls', () => ({
  getStoreIdentity: vi.fn().mockResolvedValue({ name: 'Jeffi Stores', email: '', phone: '', web: 'jeffistores.in', logoUrl: '' }),
}))

import { queryMany } from '@/lib/shared/db'
import { defaultsForCountry } from '@/lib/region/store-region'
import { invalidateStoreRegionCache } from '@/lib/region/store-region-server'
import { generateReceiptPDF, type ReceiptBusinessSettings, type ReceiptItem, type ReceiptOrder } from '@/lib/documents/receipt-pdf'
import { generatePackingSlipPDF, type PackingSlipOrder, type StoreSettings } from '@/lib/documents/packing-slip-pdf'
import { generateBrochurePDF, type BrochureProductInput, type BrochureStore } from '@/lib/documents/brochure-pdf'
import { generatePolicyPDF } from '@/lib/documents/policy-pdf'
import { labelPrice, layoutLabel } from '@/lib/documents/label-layout'
import { productContent } from '@/lib/documents/label-content'
import type { Policy } from '@/lib/legals/policies'

// The papers load pdfkit through eval('require'), out of vi.mock's reach: what they print is read off the real class.
const PDFDocument = createRequire(__filename)('pdfkit')

async function printed(draw: () => Promise<unknown>): Promise<string[]> {
  const text = vi.spyOn(PDFDocument.prototype, 'text')
  try {
    await draw()
    return text.mock.calls.map(call => String(call[0]))
  } finally {
    text.mockRestore()
  }
}

const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const mockQueryMany = vi.mocked(queryMany)
// 20:00 UTC on 31 Dec: already 1 Jan in India, still 31 Dec in Berlin.
const MOMENT = '2026-12-31T20:00:00Z'

beforeEach(() => {
  mockQueryMany.mockResolvedValue([])
  invalidateStoreRegionCache()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('receipt', () => {
  const business: ReceiptBusinessSettings = {
    legalName: 'Jeffi Stores Pvt Ltd',
    tradeName: 'Jeffi Stores',
    address: 'Station Road, Raipur, CG 492001',
    phone: '',
    gstin: '22AAAAA0000A1Z5',
  }
  const order: ReceiptOrder = {
    invoice_number: 'R-001',
    invoice_date: MOMENT,
    payment_mode: 'Cash',
    taxable_amount: 847.46,
    cgst_amount: 76.27,
    sgst_amount: 76.27,
    igst_amount: 0,
    is_igst: false,
    total_amount: 1000,
  }
  const items: ReceiptItem[] = [
    {
      product_name: 'Widget A',
      quantity: 2,
      unit_price: 500,
      total_price: 1000,
      taxable_amount: 847.46,
      cgst_amount: 76.27,
      sgst_amount: 76.27,
      igst_amount: 0,
      gst_rate: 18,
    },
  ]

  it('prints GST, rupees and words in India and none of them abroad, each on its own calendar', async () => {
    const india = await printed(() => generateReceiptPDF(order, items, business))
    const germany = await printed(() =>
      generateReceiptPDF(order, items, { ...business, address: 'Unter den Linden 1, 10117 Berlin', region: GERMANY })
    )

    expect(india).toEqual(expect.arrayContaining(['GSTIN: 22AAAAA0000A1Z5', 'CGST', 'SGST', 'Rs. 1,000.00', '01 Jan 2027']))
    expect(india.some(s => s.startsWith('Amount in words'))).toBe(true)

    expect(germany).toEqual(expect.arrayContaining(['EUR 1,000.00', '31 Dec 2026', 'Unter den Linden 1, 10117 Berlin, Germany']))
    expect(germany.filter(s => /GSTIN|CGST|SGST|IGST|Taxable|Rs\./.test(s) || s.startsWith('Amount in words'))).toEqual([])
  })

  it('prints the order currency when the order names one', async () => {
    const lines = await printed(() => generateReceiptPDF({ ...order, currency: 'USD' }, items, { ...business, region: GERMANY }))
    expect(lines).toContain('USD 1,000.00')
  })

  it("shows a discounted line's MRP in India and its price abroad", async () => {
    const discounted: ReceiptItem[] = [{ ...items[0], unit_price: 600, discount_amount: 200 }]
    const india = await printed(() => generateReceiptPDF(order, discounted, business))
    const germany = await printed(() => generateReceiptPDF(order, discounted, { ...business, region: GERMANY }))
    expect(india).toContain('MRP Rs. 1,200.00  Disc -Rs. 200.00')
    expect(germany).toContain('Price EUR 1,200.00  Disc -EUR 200.00')
    expect(germany.some(s => s.startsWith('MRP'))).toBe(false)
  })

  it('keeps an amount of lakhs on one line in the item rows and the totals', async () => {
    const lakhs = 1234567
    const text = vi.spyOn(PDFDocument.prototype, 'text')
    const dear: ReceiptItem[] = [{ ...items[0], quantity: 1, unit_price: lakhs, total_price: lakhs }]
    await generateReceiptPDF({ ...order, taxable_amount: lakhs, total_amount: lakhs }, dear, business)
    const amounts = (text.mock.calls as any[][]).filter(([line]) => /^(Rs\. )?12,34,567\.00$/.test(String(line)))
    text.mockRestore()
    const ruler = new PDFDocument().font('Helvetica').fontSize(7)
    expect(amounts).toHaveLength(4)
    for (const [line, , , options] of amounts) expect(ruler.widthOfString(line)).toBeLessThanOrEqual(options.width)
  })
})

describe('packing slip', () => {
  const store: StoreSettings = {
    name: 'Jeffi Stores',
    address: 'Station Road',
    city: 'Raipur',
    phone: '',
    email: '',
    gstin: '22AAAAA0000A1Z5',
    web: 'jeffistores.in',
  }
  const order: PackingSlipOrder = {
    id: 'order-1',
    order_number: 'ON-001',
    created_at: MOMENT,
    customer_name: 'Asha Verma',
    shipping_address: {
      full_name: 'Asha Verma',
      address_line1: '12 MG Road',
      city: 'Raipur',
      state: 'Chhattisgarh',
      postal_code: '492001',
    },
    items: [{ product_name: 'Hex Bolt M8', quantity: 5, unit_price: 25, total_price: 125, hsn_code: '7318', gst_rate: 18 }],
    total_amount: 125,
    subtotal: 125,
    discount_amount: 0,
    shipping_amount: 0,
  }

  it('drops GST columns and prints the address and amounts the country way abroad', async () => {
    const india = await printed(() => generatePackingSlipPDF(order, store))
    const germany = await printed(() =>
      generatePackingSlipPDF(
        {
          ...order,
          shipping_address: {
            full_name: 'Anna Schmidt',
            address_line1: 'Hauptstrasse 5',
            city: 'Berlin',
            state: '',
            postal_code: '10117',
            country_code: 'DE',
          },
        },
        { ...store, address: 'Unter den Linden 1', city: '10117 Berlin', region: GERMANY }
      )
    )

    expect(india).toEqual(expect.arrayContaining(['HSN/', 'GSTIN: 22AAAAA0000A1Z5', 'Rs.125.00', 'Raipur, Chhattisgarh', 'PIN: 492001']))
    expect(india.some(s => s.includes('01 Jan 2027'))).toBe(true)

    expect(germany).toEqual(expect.arrayContaining(['EUR 125.00', '10117 Berlin', 'Germany']))
    expect(germany.some(s => s.includes('Unter den Linden 1, 10117 Berlin, Germany'))).toBe(true)
    expect(germany.some(s => s.includes('31 Dec 2026'))).toBe(true)
    expect(germany.filter(s => /HSN|SAC|GSTIN|PIN:|Rs\./.test(s))).toEqual([])
  })

  it("names the country of the parcel's address in the buyer's language", async () => {
    const vienna = { full_name: 'Anna Schmidt', address_line1: 'Ringstraße 5', city: 'Wien', state: '', postal_code: '1010', country: 'Austria', country_code: 'AT' }
    const slip = (locale?: string) =>
      printed(() => generatePackingSlipPDF({ ...order, recipient_locale: locale, shipping_address: vienna }, { ...store, address: 'Unter den Linden 1', city: '10117 Berlin', region: GERMANY }))
    expect(await slip('de')).toEqual(expect.arrayContaining(['1010 Wien', 'Österreich']))
    expect(await slip()).toEqual(expect.arrayContaining(['1010 Wien', 'Austria']))
  })

  it('ends an Indian address with India from a store abroad, and with its PIN between two Indian ends', async () => {
    const indian = { full_name: 'Asha Verma', address_line1: '12 MG Road', city: 'Raipur', state: 'Chhattisgarh', postal_code: '492001', country_code: 'IN' }
    const fromGermany = await printed(() =>
      generatePackingSlipPDF({ ...order, shipping_address: indian }, { ...store, address: 'Unter den Linden 1', city: '10117 Berlin', region: GERMANY })
    )
    const fromIndia = await printed(() => generatePackingSlipPDF({ ...order, shipping_address: indian }, store))

    expect(fromGermany).toEqual(expect.arrayContaining(['Raipur, Chhattisgarh', 'PIN: 492001', 'India']))
    expect(fromGermany.indexOf('India')).toBe(fromGermany.indexOf('PIN: 492001') + 1)
    expect(fromIndia).toEqual(expect.arrayContaining(['Raipur, Chhattisgarh', 'PIN: 492001']))
    expect(fromIndia).not.toContain('India')
  })

  it("prints a marketplace order's town under the customer's name, and says so when not even the town is known", async () => {
    const market = { ...order, customer_name: 'Amazon customer', customer_phone: null }
    const town = await printed(() => generatePackingSlipPDF({ ...market, shipping_address: { city: 'Pune', state: 'Maharashtra', postal_code: '411001', country: 'IN' } }, store))
    const nothing = await printed(() => generatePackingSlipPDF({ ...market, shipping_address: { city: null, state: null, postal_code: null, country: 'IN' } }, store))

    const at = town.indexOf('SHIP TO')
    expect(town.slice(at + 1, at + 4)).toEqual(['Amazon customer', 'Pune, Maharashtra', 'PIN: 411001'])
    expect(nothing).toContain('No shipping address on file')
    expect([...town, ...nothing].filter(s => /null|undefined/.test(s))).toEqual([])
  })
})

describe('brochure', () => {
  const store: BrochureStore = {
    name: 'Jeffi Stores',
    address: 'Station Road',
    city: 'Raipur',
    phone: '',
    email: '',
    gstin: '22AAAAA0000A1Z5',
    web: 'jeffistores.in',
  }
  const products: BrochureProductInput[] = [{ id: 'p1', name: 'Hex Bolt M8', slug: 'hex-bolt-m8', sku: 'HB-M8', mrp: 1200, base_price: 1000 }]

  it('prices in the store currency and shows the GSTIN only in India', async () => {
    const india = await printed(() => generateBrochurePDF(products, { store, showPrices: true }))
    const germany = await printed(() =>
      generateBrochurePDF(products, { store: { ...store, address: 'Unter den Linden 1', city: '10117 Berlin', region: GERMANY }, showPrices: true })
    )

    expect(india).toEqual(expect.arrayContaining(['Rs.1,000.00', 'Rs.1,200.00']))
    expect(india.some(s => s.includes('GSTIN: 22AAAAA0000A1Z5'))).toBe(true)

    expect(germany).toEqual(expect.arrayContaining(['EUR 1,000.00', 'EUR 1,200.00', 'Unter den Linden 1, 10117 Berlin, Germany']))
    expect(germany.filter(s => /GSTIN|Rs\./.test(s))).toEqual([])
  })

  it("says From where a product's options cost differently, in its column at any price", async () => {
    const of = (id: string, name: string, base_price: number) => ({ id, name, slug: id, sku: id, mrp: null, base_price, price_varies: true })
    // The second size of a name goes to the list pages, with their narrow price column.
    const sizes = [of('p1', 'Steel Pipe 10mm', 1000), of('p2', 'Steel Pipe 12mm', 12345678)]
    const said: { text: string; right: number }[] = []
    const text = vi.spyOn(PDFDocument.prototype, 'text').mockImplementation(function (this: any, s: string, _x: number, _y: number, o?: { width?: number }) {
      if (String(s).startsWith('From ')) said.push({ text: String(s), right: (o?.width ?? 0) - this.widthOfString(String(s)) })
      return this
    })
    await generateBrochurePDF(sizes, { store, showPrices: true })
    text.mockRestore()
    expect(said.map(s => s.text)).toEqual(['From Rs.1,000.00', 'From Rs.1,23,45,678.00'])
    expect(said.every(s => s.right >= -0.01)).toBe(true)
  })
})

describe('policy', () => {
  const policy: Policy = {
    slug: 'privacy-policy',
    title: 'Privacy Policy',
    description: 'How we handle your data.',
    lastUpdated: '2024-01-01',
    sections: [{ heading: 'Introduction', body: 'We value your privacy.' }],
  }
  const germanyRows = [
    { key: 'store_country', value: 'DE' },
    { key: 'store_currency', value: 'EUR' },
    { key: 'store_time_zone', value: 'Europe/Berlin' },
    { key: 'tax_regime', value: 'none' },
  ]

  it("dates the seal and the footer's year on the store calendar", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(MOMENT))

    const india = await printed(() => generatePolicyPDF(policy))
    invalidateStoreRegionCache()
    // Only the region read passes the keys it wants; the address read passes none.
    mockQueryMany.mockImplementation((async (_sql: string, params?: unknown[]) => (Array.isArray(params?.[0]) ? germanyRows : [])) as never)
    const germany = await printed(() => generatePolicyPDF(policy))

    expect(india).toContain('01 Jan 2027')
    expect(india.some(s => s.startsWith('© 2027 '))).toBe(true)
    expect(germany).toContain('31 Dec 2026')
    expect(germany.some(s => s.startsWith('© 2026 '))).toBe(true)
  })
})

describe('shelf label', () => {
  const product = { name: 'Hex Bolt M8', sku: 'HB-M8', mrp: 25, base_price: 20, price_ex_gst: 16.95, gst_percentage: 18 }
  const words = (currency?: string) =>
    layoutLabel(productContent({ ...product, currency }), 60, 40).ops.flatMap(op => (op.type === 'text' ? [op.text] : []))

  it('keeps the rupee price as it was and adds the currency only when one is named', () => {
    expect(labelPrice(product)).toEqual({ price: 20, mrp: 25, exGst: 16.95 })
    expect(labelPrice(product)).not.toHaveProperty('currency')
    expect(labelPrice({ ...product, currency: 'EUR' })).toEqual({ price: 20, mrp: 25, exGst: 16.95, currency: 'EUR' })
  })

  it("prints India's MRP wording in rupees and the bare amounts in another currency", () => {
    const india = words()
    const germany = words('EUR')

    expect(india).toEqual(expect.arrayContaining(['MRP', 'Rs. 25.00', 'Rs. 20.00']))
    expect(germany).toEqual(expect.arrayContaining(['EUR 25.00', 'EUR 20.00']))
    expect(germany.filter(s => /MRP|GST|taxes|Rs\./.test(s))).toEqual([])
  })
})
