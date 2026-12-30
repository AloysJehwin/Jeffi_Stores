import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({
  tenant: {} as Record<string, unknown>, saved: [] as unknown[][], lut: null as object | null, held: [] as unknown[], row: {} as Record<string, unknown>, fy: [] as unknown[],
}))
const m = vi.hoisted(() => ({ fetchService: vi.fn(), rate: vi.fn(), sent: vi.fn() }))

const query = async (sql: string, params: unknown[] = []) => {
  if (sql.includes('FROM site_settings')) return { rows: [
    { key: 'business_trade_name', value: 'Jeffi Stores' }, { key: 'business_address', value: '1 Mill Road, Coimbatore' },
    { key: 'business_state', value: 'Tamil Nadu' }, { key: 'business_gstin', value: '33ABCDE1234F1Z5' },
  ] }
  if (sql.includes('FROM tenants')) return { rows: [db.tenant] }
  if (sql.includes('FROM platform_infra')) return { rows: db.lut ? [{ value: JSON.stringify(db.lut) }] : [] }
  if (sql.includes("error = 'lut_missing'")) return { rows: db.held.map(charge => ({ charge })) }
  if (sql.includes('FOR UPDATE')) return { rows: [{ id: 'row-1', number: 'JC/26-27/014', sent_at: null, ...db.row }] }
  if (sql.includes('INSERT INTO document_sequences')) return (db.fy.push(params[1]), { rows: [{ seq: 7 }] })
  if (sql.startsWith('UPDATE platform_invoices')) db.saved.push(params)
  return { rows: [] }
}
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query, connect: async () => ({ query, release: () => {} }) }) }))
vi.mock('@/lib/ecom/service-client', () => ({ fetchService: m.fetchService }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: m.sent }))
vi.mock('@/lib/payments/wallet', () => ({ FLAGSHIP_TENANT_ID: 'flagship' }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: m.rate }))

import { indiaDay, lutYearOf, lutYearsAround } from '@jeffi/gst'
import { EXPORT_ENDORSEMENT, issueHeldInvoices, issuePlatformInvoice } from '@/lib/billing/platform-invoice'

const charge = { tenantId: 't-1', kind: 'subscription' as const, externalRef: 'pay_1', sac: '998315', description: 'Jeffi subscription (monthly): Grow', amountInr: 2235, pricesIncludeGst: true }
const seller = { name: 'Jeffi Stores', address: '1 Mill Road, Coimbatore', state: 'Tamil Nadu', gstin: '33ABCDE1234F1Z5', email: undefined, phone: undefined }
const answer = (totals: object) => m.fetchService.mockImplementation(async (_s: string, _t: unknown, path: string) =>
  path.endsWith('/pdf') ? new Response('pdf') : Response.json({ id: 'doc-1', view_url: 'https://docs.test/d/1', totals }))
const posted = () => m.fetchService.mock.calls[0][3].body
const mailed = () => m.sent.mock.calls[0][0] as { to: string; html: string; attachments: unknown[] }

// A made-up letter, for this financial year.
const LUT = { number: 'AD3312260012345', year: lutYearOf(indiaDay()) }
const germany = {
  display_name: 'Werkmeister', country: 'DE', business_name: 'Werkmeister GmbH', gst_number: null, pan: 'DE123456789', business_address: 'Hauptstrasse 1, 10115 Berlin, Germany',
  address_line: 'Hauptstrasse 1', address_city: 'Berlin', address_state: '', address_pincode: '10115', mobile: '+4915112345678', email: 'owner@example.de', preferred_locale: 'en',
}

beforeEach(() => {
  vi.clearAllMocks()
  db.saved = []
  db.lut = LUT
  db.held = []
  db.row = {}
  db.fy = []
  m.rate.mockResolvedValue({ rate: 88 })
  m.sent.mockResolvedValue(undefined)
})

describe("Jeffi's invoice to a store", () => {
  it('in India: 18% GST inside the price, and nothing about exports', async () => {
    db.tenant = {
      display_name: 'Sample Traders', business_name: 'Sample Traders LLP', gst_number: '29abcde1234f1z5', business_address: '14 MG Road, Bengaluru',
      mobile: '9000000001', email: 'owner@example.com', preferred_locale: 'en', pan: 'ABCDE1234F', address_line: '14 MG Road', address_city: 'Bengaluru',
    }
    answer({ cgst: 0, sgst: 0, igst: 340.93, total: 2235 })
    await issuePlatformInvoice(charge)
    expect(posted()).toEqual({
      number: 'JC/26-27/014', reference: 'pay_1', seller,
      buyer: { name: 'Sample Traders LLP', address: '14 MG Road, Bengaluru', gstin: '29ABCDE1234F1Z5', state: 'Karnataka', email: 'owner@example.com', phone: '9000000001' },
      items: [{ description: 'Jeffi subscription (monthly): Grow', hsn: '998315', quantity: 1, unit: 'service', unit_price: 2235, gst_rate: 18 }],
      prices_include_gst: true,
      notes: 'Paid online via Razorpay (payment pay_1). Thank you for choosing Jeffi Commerce.',
      locale: 'en',
    })
    expect(m.rate).not.toHaveBeenCalled()
    expect(mailed().to).toBe('owner@example.com')
    for (const text of ['Taxable value', '₹1,894.07', 'GST', '₹340.93', '₹2,235.00']) expect(mailed().html).toContain(text)
    expect(db.saved[0].slice(4)).toEqual([1894.07, 340.93, 2235, 'owner@example.com', null])
  })

  it('abroad: an export without GST, with the country, the tax ID, the endorsement and the dollar figure', async () => {
    db.tenant = germany
    answer({ cgst: 0, sgst: 0, igst: 0, total: 2235 })
    await issuePlatformInvoice(charge)
    expect(posted()).toMatchObject({
      seller,
      buyer: { name: 'Werkmeister GmbH', address: 'Hauptstrasse 1', city: 'Berlin', pincode: '10115', country: 'DE', tax_id: 'DE123456789' },
      items: [{ unit_price: 2235, gst_rate: 0 }],
      prices_include_gst: false,
    })
    expect(posted().buyer).not.toHaveProperty('gstin')
    expect(posted().notes.split('\n')).toEqual([
      EXPORT_ENDORSEMENT,
      'Letter of undertaking: AD3312260012345.',
      'Place of supply: outside India. Country of destination: Germany.',
      '₹2,235.00 is about $25.40 at ₹88.00 to the US dollar.',
      'Paid online via Razorpay (payment pay_1). Thank you for choosing Jeffi Commerce.',
    ])
    expect(mailed().to).toBe('owner@example.de')
    expect(mailed().html).toContain('₹2,235.00')
    expect(mailed().html).not.toMatch(/GST|Taxable value/)
    expect(mailed().attachments).toHaveLength(1)
    expect(db.saved[0].slice(4)).toEqual([2235, 0, 2235, 'owner@example.de', 'DE', 'INR', 2235, 1, 'AD3312260012345'])
    expect(posted()).not.toHaveProperty('currency')
  })

  it('abroad without a dollar rate or address parts, the paper still goes out', async () => {
    m.rate.mockRejectedValue(new Error('offline'))
    db.tenant = { display_name: 'Atelier', country: 'fr', business_address: '1 Rue de Rivoli, 75001 Paris, France', email: null }
    answer({ cgst: 0, sgst: 0, igst: 0, total: 1000 })
    await issuePlatformInvoice({ ...charge, kind: 'wallet_topup', amountInr: 1000, pricesIncludeGst: false, credited: 1000 })
    expect(posted().buyer).toMatchObject({ name: 'Atelier', address: '1 Rue de Rivoli, 75001 Paris, France', country: 'FR' })
    expect(posted().notes).not.toContain('US dollar')
    expect(db.saved[0][8]).toBe('FR')
  })

  it("abroad in the store's own currency: the invoice in it, with its rupee value at the rate it was booked at", async () => {
    db.tenant = germany
    answer({ cgst: 0, sgst: 0, igst: 0, total: 42.99 })
    // Made-up: €42.99 booked at ₹98.04 to the euro.
    await issuePlatformInvoice({ ...charge, amountInr: 4214.74, own: { currency: 'EUR', amount: 42.99, inrRate: 98.04 } })
    expect(posted()).toMatchObject({ currency: 'EUR', items: [{ unit_price: 42.99, gst_rate: 0 }], prices_include_gst: false })
    expect(posted().notes.split('\n')).toEqual([
      EXPORT_ENDORSEMENT,
      'Letter of undertaking: AD3312260012345.',
      'Place of supply: outside India. Country of destination: Germany.',
      '€42.99 is ₹4,214.74 at ₹98.04 per EUR.',
      'Paid online via Razorpay (payment pay_1). Thank you for choosing Jeffi Commerce.',
    ])
    expect(m.rate).not.toHaveBeenCalled()
    expect(mailed().html).toContain('€42.99')
    expect(mailed().html).not.toContain('₹')
    expect(db.saved[0].slice(4)).toEqual([4214.74, 0, 4214.74, 'owner@example.de', 'DE', 'EUR', 42.99, 98.04, 'AD3312260012345'])
  })

  it('abroad without a letter of undertaking: none is issued, the row says why and keeps the charge with its day', async () => {
    db.tenant = germany
    db.lut = { number: 'AD3312260012345', year: '2019-20' }
    const own = { ...charge, amountInr: 4214.74, own: { currency: 'EUR', amount: 42.99, inrRate: 98.04 } }
    await issuePlatformInvoice({ ...own, day: '2026-12-29' })
    expect(m.fetchService).not.toHaveBeenCalled()
    expect(m.sent).not.toHaveBeenCalled()
    expect(db.saved[0]).toEqual(['row-1', 'DE', 'EUR', 42.99, 98.04, 4214.74, JSON.stringify({ ...own, day: '2026-12-29' })])
  })

  // The last day of the financial year before this one, and that year.
  const [lastYear, thisYear] = lutYearsAround(indiaDay())
  const lastDay = `${Number(lastYear.slice(0, 4)) + 1}-03-31`

  it("names the letter of the year the charge fell in; the invoice is numbered in the year it is issued", async () => {
    db.tenant = germany
    db.lut = { letters: { [lastYear]: 'AD3303250000001', [thisYear]: 'AD3304260000002' } }
    db.row = { number: null }
    answer({ cgst: 0, sgst: 0, igst: 0, total: 42.99 })
    await issuePlatformInvoice({ ...charge, amountInr: 4214.74, own: { currency: 'EUR', amount: 42.99, inrRate: 98.04 }, day: lastDay })
    expect(posted().notes).toContain('Letter of undertaking: AD3303250000001.')
    expect(posted().number).toBe(`JC/${thisYear.slice(2)}/007`)
    expect(db.fy).toEqual([thisYear.slice(2)])
    expect(db.saved[0].at(-1)).toBe('AD3303250000001')
  })

  it("holds a charge whose year has no letter though this year has one, keeping the day it was first tried", async () => {
    db.tenant = germany
    db.lut = { letters: { [thisYear]: 'AD3304260000002' } }
    // First tried at 15:30 in India on the last day of the year before.
    db.row = { created_at: `${lastDay}T10:00:00.000Z` }
    await issuePlatformInvoice(charge)
    expect(m.fetchService).not.toHaveBeenCalled()
    expect(db.saved[0].at(-1)).toBe(JSON.stringify({ ...charge, day: lastDay }))
  })

  it('refuses a charge in another currency to a store in India', async () => {
    db.tenant = { display_name: 'Sample Traders', gst_number: '29abcde1234f1z5', email: 'owner@example.com', preferred_locale: 'en' }
    await issuePlatformInvoice({ ...charge, own: { currency: 'USD', amount: 26.99, inrRate: 83.33 } })
    expect(m.fetchService).not.toHaveBeenCalled()
    expect(db.saved).toEqual([])
  })

  it('issues the held invoices once a letter holds', async () => {
    db.tenant = germany
    answer({ cgst: 0, sgst: 0, igst: 0, total: 2235 })
    db.held = [charge]
    expect(await issueHeldInvoices()).toBe(1)
    expect(posted().notes).toContain('Letter of undertaking: AD3312260012345.')
    expect(db.saved[0].at(-1)).toBe('AD3312260012345')
  })
})
