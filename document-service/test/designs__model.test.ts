import { describe, it, expect } from 'vitest'
import type { DocumentType, RenderDocumentRequest } from '@jeffi/api-contracts'
import { defaultsForCountry } from '@jeffi/i18n'
import { buildModel, moneyIn } from '../src/designs/model'
import { columns, Footer, theme } from '../src/designs/kit'
import { computeTotals } from '../src/totals'
import { sampleRequest, sampleRequestAbroad } from '../src/designs/sample'
import { withRegionDefaults } from '../src/regime'
import { docText } from '../src/lib/doc-text'

// 20:00 UTC on 31 Dec: still 31 Dec in Berlin, already 1 Jan in India.
const AT = '2026-12-31T20:00:00Z'

const eur = (type: DocumentType = 'invoice'): RenderDocumentRequest => ({
  ...sampleRequest(type),
  seller: { name: 'Nova GmbH', address: 'Hauptstraße 5', city: 'Berlin', pincode: '10115', country: 'DE', gstin: '29ABCDE1234F1Z5', email: 'konto@nova.de' },
  buyer: { name: 'Anna Martin', address: 'Rue de Rivoli 1', city: 'Paris', pincode: '75001', country: 'FR' },
  ship_to: undefined,
  currency: 'EUR',
  tax_regime: 'none',
  date: AT,
})
const inr = (type: DocumentType = 'invoice'): RenderDocumentRequest => ({ ...sampleRequest(type), date: AT })

const model = (type: DocumentType, req: RenderDocumentRequest, timeZone: string) =>
  buildModel(type, req, computeTotals(req), 'INV/1', 'https://x.test/d/abc', {}, undefined, timeZone)

describe('document model abroad and in India', () => {
  it('an EUR invoice under no regime has no GST, no amount in words and the store-local date; the Indian one keeps all three', async () => {
    const de = await model('invoice', eur(), 'Europe/Berlin')
    expect(de.title).toBe('Invoice')
    expect([de.gst, de.showTax]).toEqual([false, false])
    expect(de.amountWords).toBe('')
    expect(de.seller.gstin).toBeUndefined()
    expect(de.seller.lines).toEqual(['Hauptstraße 5', '10115 Berlin', 'Germany', 'konto@nova.de'])
    expect(de.buyer.lines).toEqual(['Rue de Rivoli 1', '75001 Paris', 'France'])
    expect(de.money(1234.5)).toBe('€1,234.50')
    expect(de.date).toBe('31 Dec 2026')
    expect(de.totals.cgst + de.totals.sgst + de.totals.igst).toBe(0)
    expect(columns(de).map(c => c.key)).toEqual(['i', 'd', 'q', 'r', 'a'])

    const india = await model('invoice', inr(), 'Asia/Kolkata')
    expect(india.title).toBe('Tax Invoice')
    expect([india.gst, india.showTax]).toEqual([true, true])
    expect(india.amountWords).toMatch(/^Rupees .+ Only$/)
    expect(india.seller.gstin).toBe('29ABCDE1234F1Z5')
    expect(india.seller.lines).toEqual(['14, 2nd Cross, Indiranagar', 'Bengaluru, Karnataka, 560038', '+91 98450 12345', 'accounts@novaretail.in'])
    expect(india.money(1234.5)).toBe('₹1,234.50')
    expect(india.date).toBe('01 Jan 2027')
    expect(india.totals.igst).toBeGreaterThan(0)
    expect(columns(india).map(c => c.key)).toEqual(['i', 'd', 'h', 'q', 'r', 'g', 't', 'a'])
  })

  it("in German the countries, quantities and units are the paper's own; an Indian store's stay as they were", async () => {
    const text = await docText('de')
    const pieces = (req: RenderDocumentRequest) => ({ ...req, items: [{ ...req.items[0]!, quantity: 1500, unit: 'pcs' }] })
    const draw = (req: RenderDocumentRequest, zone: string) => buildModel('invoice', req, computeTotals(req), 'INV/1', 'https://x.test/d/abc', {}, text, zone)
    const quantity = (m: Awaited<ReturnType<typeof draw>>) => columns(m).find(c => c.key === 'q')!.get(m.lines[0]!, 0)
    const de = await draw(pieces(eur()), 'Europe/Berlin')
    expect(de.seller.lines).toEqual(['Hauptstraße 5', '10115 Berlin', 'Deutschland', 'konto@nova.de'])
    expect(de.buyer.lines).toEqual(['Rue de Rivoli 1', '75001 Paris', 'Frankreich'])
    expect(quantity(de)).toBe('1.500 Stk.')
    expect(quantity(await draw(pieces(inr()), 'Asia/Kolkata'))).toBe('1500 pcs')
    expect(quantity(await model('invoice', pieces(eur()), 'Europe/Berlin'))).toBe('1500 pcs')
  })

  it('a packing slip abroad drops the HSN column and gives the description its width', async () => {
    const de = columns(await model('packing_slip', eur('packing_slip'), 'Europe/Berlin'))
    expect(de.map(c => c.key)).toEqual(['i', 'd', 'q', 'c'])
    expect(de.reduce((s, c) => s + c.w, 0)).toBeCloseTo(1, 5)
    const india = columns(await model('packing_slip', inr('packing_slip'), 'Asia/Kolkata'))
    expect(india.map(c => c.key)).toEqual(['i', 'd', 'h', 'q', 'c'])
  })

  it('a buyer with no country is where the seller is', async () => {
    const req = { ...eur(), buyer: { name: 'Jonas', address: 'Marienplatz 1', city: 'München', pincode: '80331' } }
    expect((await model('invoice', req, 'Europe/Berlin')).buyer.lines).toEqual(['Marienplatz 1', '80331 München', 'Germany'])
  })

  it('an Indian buyer of a seller abroad gets a country line; between two Indian ends there is none', async () => {
    const priya = inr().buyer
    const de = await model('invoice', { ...eur(), buyer: { ...priya, country: 'IN' } }, 'Europe/Berlin')
    expect(de.buyer.lines).toEqual(['Flat 302, Lake View Apartments', 'Chennai, Tamil Nadu, 600042', 'India', '+91 94442 49012', 'priya@example.com'])
    const india = await model('invoice', { ...inr(), buyer: { ...priya, country: 'IN' } }, 'Asia/Kolkata')
    expect(india.buyer.lines).toEqual(['Flat 302, Lake View Apartments', 'Chennai, Tamil Nadu, 600042', '+91 94442 49012', 'priya@example.com'])
  })

  it('a buyer abroad prints its tax ID under the country; an Indian one never does', async () => {
    const buyer = { name: 'Nova GmbH', address: 'Hauptstraße 5', city: 'Berlin', pincode: '10115', country: 'DE', tax_id: 'DE123456789' }
    expect((await model('invoice', { ...inr(), buyer }, 'Asia/Kolkata')).buyer.lines).toEqual(['Hauptstraße 5', '10115 Berlin', 'Germany', 'Tax ID: DE123456789'])
    expect((await model('invoice', { ...inr(), buyer: { ...inr().buyer, tax_id: 'X1' } }, 'Asia/Kolkata')).buyer.lines.join()).not.toContain('X1')
  })

  it("a request without a currency reads India's, as its seller does", async () => {
    const india = await model('invoice', { ...inr(), currency: undefined }, 'Asia/Kolkata')
    expect(india.money(1234.5)).toBe('₹1,234.50')
    expect(india.amountWords).toMatch(/^Rupees .+ Only$/)
  })

  it('the sample of a store abroad is at home in its country, with nothing Indian on it', async () => {
    const germany = { country: 'DE', ...defaultsForCountry('DE') }
    const de = await model('invoice', withRegionDefaults(sampleRequestAbroad('invoice'), germany), germany.timeZone)
    expect([de.title, de.gst, de.showTax, de.amountWords]).toEqual(['Invoice', false, false, ''])
    expect(de.seller).toEqual({ name: 'Nova Retail', lines: ['4 Sample Square', 'Sample Town', 'Germany', 'accounts@example.com'] })
    expect(de.buyer.lines).toEqual(['12 Sample Street', 'Sample Town', 'Germany', 'alex.morgan@example.com'])
    expect(de.money(de.totals.total)).toBe('€313.40')
    expect(de.lines.map(l => [l.hsn, l.gstRate])).toEqual([[null, 0], [null, 0], [null, 0], [null, 0]])
    expect(JSON.stringify([sampleRequestAbroad('invoice'), sampleRequestAbroad('label')])).not.toMatch(/Bengaluru|Chennai|gstin|hsn|INR|\+91|p\.a\./)
  })

  it('the footer calls an invoice without GST an invoice, and keeps the tax invoice where GST is charged', async () => {
    // A hook-free component: its text is read off the element tree.
    const texts = (node: any): string[] =>
      node == null || typeof node === 'boolean' ? []
        : typeof node === 'string' || typeof node === 'number' ? [String(node)]
          : Array.isArray(node) ? node.flatMap(texts) : texts(node.props?.children)
    const t = theme('#112233', 'modern')
    expect(texts(Footer({ m: await model('invoice', eur(), 'Europe/Berlin'), t }))).toContain('Scan or open to view this invoice online')
    expect(texts(Footer({ m: await model('invoice', inr(), 'Asia/Kolkata'), t }))).toContain('Scan or open to view this tax invoice online')
    expect(texts(Footer({ m: await model('quotation', eur('quotation'), 'Europe/Berlin'), t }))).toContain('Scan or open to view this quotation online')
  })
})

describe('moneyIn', () => {
  it("keeps INR's form and formats other currencies with their own digits", () => {
    expect(moneyIn('INR')(123456.5)).toBe('₹1,23,456.50')
    expect(moneyIn('EUR')(123456.5)).toBe('€123,456.50')
    expect(moneyIn('JPY')(1234.5)).toBe('¥1,235')
  })
})
