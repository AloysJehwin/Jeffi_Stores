import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ tenant: {} as Record<string, unknown>, saved: [] as unknown[][] }))
const m = vi.hoisted(() => ({ fetchService: vi.fn(), rate: vi.fn(), sent: vi.fn() }))

const query = async (sql: string, params: unknown[] = []) => {
  if (sql.includes('FROM site_settings')) return { rows: [
    { key: 'business_trade_name', value: 'Jeffi Stores' }, { key: 'business_address', value: '1 Mill Road, Coimbatore' },
    { key: 'business_state', value: 'Tamil Nadu' }, { key: 'business_gstin', value: '33ABCDE1234F1Z5' },
  ] }
  if (sql.includes('FROM tenants')) return { rows: [db.tenant] }
  if (sql.includes('FOR UPDATE')) return { rows: [{ id: 'row-1', number: 'JC/26-27/014', sent_at: null }] }
  if (sql.startsWith('UPDATE platform_invoices')) db.saved.push(params)
  return { rows: [] }
}
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query, connect: async () => ({ query, release: () => {} }) }) }))
vi.mock('@/lib/ecom/service-client', () => ({ fetchService: m.fetchService }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: m.sent }))
vi.mock('@/lib/payments/wallet', () => ({ FLAGSHIP_TENANT_ID: 'flagship' }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: m.rate }))

import { EXPORT_ENDORSEMENT, issuePlatformInvoice } from '@/lib/billing/platform-invoice'

const charge = { tenantId: 't-1', kind: 'subscription' as const, externalRef: 'pay_1', sac: '998315', description: 'Jeffi subscription (monthly): Grow', amountInr: 2235, pricesIncludeGst: true }
const seller = { name: 'Jeffi Stores', address: '1 Mill Road, Coimbatore', state: 'Tamil Nadu', gstin: '33ABCDE1234F1Z5', email: undefined, phone: undefined }
const answer = (totals: object) => m.fetchService.mockImplementation(async (_s: string, _t: unknown, path: string) =>
  path.endsWith('/pdf') ? new Response('pdf') : Response.json({ id: 'doc-1', view_url: 'https://docs.test/d/1', totals }))
const posted = () => m.fetchService.mock.calls[0][3].body
const mailed = () => m.sent.mock.calls[0][0] as { to: string; html: string; attachments: unknown[] }

beforeEach(() => {
  vi.clearAllMocks()
  db.saved = []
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
    db.tenant = {
      display_name: 'Werkmeister', country: 'DE', business_name: 'Werkmeister GmbH', gst_number: null, pan: 'DE123456789', business_address: 'Hauptstrasse 1, 10115 Berlin, Germany',
      address_line: 'Hauptstrasse 1', address_city: 'Berlin', address_state: '', address_pincode: '10115', mobile: '+4915112345678', email: 'owner@example.de', preferred_locale: 'en',
    }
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
      'Place of supply: outside India. Country of destination: Germany.',
      '₹2,235.00 is about $25.40 at ₹88.00 to the US dollar.',
      'Paid online via Razorpay (payment pay_1). Thank you for choosing Jeffi Commerce.',
    ])
    expect(mailed().to).toBe('owner@example.de')
    expect(mailed().html).toContain('₹2,235.00')
    expect(mailed().html).not.toMatch(/GST|Taxable value/)
    expect(mailed().attachments).toHaveLength(1)
    expect(db.saved[0].slice(4)).toEqual([2235, 0, 2235, 'owner@example.de', 'DE'])
  })

  it('abroad without a dollar rate or address parts, the paper still goes out', async () => {
    m.rate.mockRejectedValue(new Error('offline'))
    db.tenant = { display_name: 'Atelier', country: 'fr', business_address: '1 Rue de Rivoli, 75001 Paris, France', email: null }
    answer({ cgst: 0, sgst: 0, igst: 0, total: 1000 })
    await issuePlatformInvoice({ ...charge, kind: 'wallet_topup', amountInr: 1000, pricesIncludeGst: false, credited: 1000 })
    expect(posted().buyer).toMatchObject({ name: 'Atelier', address: '1 Rue de Rivoli, 75001 Paris, France', country: 'FR' })
    expect(posted().notes).not.toContain('US dollar')
    expect(db.saved[0].at(-1)).toBe('FR')
  })
})
