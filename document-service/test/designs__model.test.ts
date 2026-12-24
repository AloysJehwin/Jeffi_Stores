import { describe, it, expect, vi } from 'vitest'
import type { DocumentType, RenderDocumentRequest } from '@jeffi/api-contracts'
import { buildModel, documentDay, moneyIn } from '../src/designs/model'
import { columns } from '../src/designs/kit'
import { computeTotals } from '../src/totals'
import { sampleRequest } from '../src/designs/sample'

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
})

describe('documentDay', () => {
  it('keeps a calendar day, reads a moment or today on the store clock', () => {
    expect(documentDay('2026-10-14', 'America/Los_Angeles')).toBe('2026-10-14')
    expect(documentDay(AT, 'Europe/Berlin')).toBe('2026-12-31')
    expect(documentDay(AT, 'Asia/Kolkata')).toBe('2027-01-01')
    expect(documentDay('not a date', 'Asia/Kolkata')).toBe('not a date')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(AT))
      expect(documentDay(undefined, 'Europe/Berlin')).toBe('2026-12-31')
      expect(documentDay(undefined, 'Asia/Kolkata')).toBe('2027-01-01')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('moneyIn', () => {
  it("keeps INR's form and formats other currencies with their own digits", () => {
    expect(moneyIn('INR')(123456.5)).toBe('₹1,23,456.50')
    expect(moneyIn('EUR')(123456.5)).toBe('€123,456.50')
    expect(moneyIn('JPY')(1234.5)).toBe('¥1,235')
  })
})
