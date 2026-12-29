// A store in Europe's order confirmation is the contract on a durable medium: the seller, the right of withdrawal, the
// terms and every charge, for shoppers only. Everywhere else the mail reads as before.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  send: vi.fn(),
  queryOne: vi.fn(),
  query: vi.fn(),
  legal: vi.fn(),
  localize: vi.fn(),
  region: null as unknown,
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: h.queryOne, queryMany: vi.fn(async () => []), query: h.query }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: h.send }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => h.region }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: 'en', enabled: ['en'] }) }))
vi.mock('@/lib/i18n/content/site-content', () => ({ localizePolicies: h.localize }))
vi.mock('@/lib/legals/store-policies', () => ({ getStoreLegalContext: h.legal }))
vi.mock('@/lib/shared/customer-links', () => ({ orderUrlById: async (id: string) => `https://brezel.example/account/orders/${id}` }))

import { sendNewOrderNotification, sendOrderConfirmationEmail } from '@/lib/email/order-confirmation'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'

const abroad = (country: string): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country) })
// The phone is on the store's legal pages only (lib/legals/eu-phone.ts), never in a mail.
const store = { businessName: 'Brezel Haus', slug: 'brezel', legalName: 'Brezel Haus GmbH', address: 'Leopoldstraße 1, 80802 München', city: 'München', email: 'hallo@brezel.example', phone: '+49 8912345678' }
const order = {
  id: 'o1', order_number: 'ORD-1', user_id: 'u1', customer_name: 'Lena Vogel', created_at: '2026-12-24T10:00:00Z',
  subtotal: '40.00', discount_amount: '5.00', shipping_amount: '4.90', total_amount: '39.90', taxable_amount: 0,
  payment_mode: 'bank_transfer', payment_status: 'pending',
}
const items = [{ product_name: 'Blue mug', quantity: 2, unit_price: '20', total_price: '40' }]
const buyer = (user_type: string) =>
  h.queryOne.mockImplementation(async (sql: string) => (sql.includes('estimated_delivery_date') ? { due: '2027-01-02', user_type } : null))
const sepa = { id: 'sepa-1', type: 'sepa', name: 'SEPA transfer', payee: { holder: 'Brezel Haus GmbH', account: 'DE89370400440532013000', swift: 'BEISDEBBXXX' }, link: '', qrUrl: '', instructions: 'Thank you,\nLena & team', requireReference: true, requireScreenshot: false }
const askedForOrder = () => h.queryOne.mock.calls.some(([sql]) => String(sql).includes('estimated_delivery_date'))

async function html(region: StoreRegion, more: object = {}): Promise<string> {
  h.region = region
  h.legal.mockResolvedValue({ slug: store.slug, info: store })
  expect(await sendOrderConfirmationEmail('lena@example.com', { ...order, ...more }, items)).toMatchObject({ success: true })
  return h.send.mock.calls.at(-1)![0].html
}

beforeEach(() => {
  h.send.mockResolvedValue({ messageId: 'm1' })
  h.localize.mockImplementation(async (list: unknown) => list)
  buyer('customer')
})

describe('order confirmation of a store in Europe', () => {
  it('names the seller, the payment, the day it comes and each charge', async () => {
    const mail = await html(abroad('DE'))
    expect(mail).toContain('Brezel Haus GmbH, Leopoldstraße 1, 80802 München')
    expect(mail).toContain('Email: hallo@brezel.example')
    expect(mail).toContain('<strong>Payment:</strong> Bank transfer')
    expect(mail).toContain('<strong>Expected delivery:</strong> 02 Jan 2027')
    expect(mail).toContain('Subtotal: €40.00')
    expect(mail).toContain('Discount: − €5.00')
    expect(mail).toContain('Shipping: €4.90')
    expect(mail).not.toContain('COD fee')
  })

  it('carries the right of withdrawal with its model form and the terms, not the rest of the returns policy', async () => {
    const mail = await html(abroad('DE'))
    expect(mail).toContain('Your contract')
    expect(mail).toContain('Your Right of Withdrawal (14 Days)')
    expect(mail).toContain('Model withdrawal form — To Brezel Haus GmbH')
    expect(mail).toContain('11. Governing law')
    expect(mail).toContain('The law of Germany applies.')
    expect(mail).not.toContain('5. Return Process')
  })

  it('never prints the store’s phone number, which its legal pages show', async () => {
    const mail = await html(abroad('DE'))
    expect(mail).toContain('To withdraw, tell us of your decision with a clear statement')
    expect(mail).toContain('For account, order, or terms-related queries write to hallo@brezel.example.')
    expect(mail).not.toMatch(/8912345678|Phone:|phone \+|call/)
  })

  it('takes each line’s translation, but for the lines that name the phone number', async () => {
    const translated = (line: string) => `»${line}«`
    h.localize.mockImplementation(async (list: { sections: { heading: string; body: string | string[] }[] }[]) =>
      list.map(p => ({ ...p, sections: p.sections.map((s, i) => ({ heading: `Abschnitt ${i}`, body: Array.isArray(s.body) ? s.body.map(translated) : translated(s.body) })) }))
    )
    const mail = await html(abroad('DE'))
    expect(mail).toContain('»Email: hallo@brezel.example«')
    expect(mail).toContain('»Support page: brezel.')
    expect(mail).toContain('»You have the right to withdraw from your purchase within 14 days without giving any reason.«')
    expect(mail).toContain('>To withdraw, tell us of your decision')
    expect(mail).toContain('>Model withdrawal form — To Brezel Haus GmbH')
    expect(mail).not.toMatch(/8912345678|Your Right of Withdrawal|Step 1: Contact us by email/)
  })

  it('calls the order received, not confirmed: the terms below accept it at dispatch', async () => {
    const mail = await html(abroad('DE'))
    expect(mail).toContain('Order Received!')
    expect(mail).not.toMatch(/CONFIRMED|Order confirmed/)
    buyer('business')
    expect(await html(abroad('DE'))).toContain('CONFIRMED')
  })

  it('holds for a British store', async () => {
    expect(await html(abroad('GB'))).toContain('Your Right of Withdrawal (14 Days)')
  })

  it('leaves a business buyer’s mail as it is', async () => {
    buyer('business')
    const mail = await html(abroad('DE'))
    expect(mail).not.toContain('Your contract')
    expect(mail).not.toContain('Shipping:')
    expect(mail).not.toContain('Expected delivery:')
  })

  it('never carries the flagship’s Indian terms', async () => {
    h.region = abroad('DE')
    h.legal.mockResolvedValue({ slug: null, info: null })
    await sendOrderConfirmationEmail('lena@example.com', order, items)
    const mail = h.send.mock.calls.at(-1)![0].html
    expect(mail).toContain('Shipping: €4.90')
    expect(mail).not.toContain('Your contract')
    expect(mail).not.toContain('Indian law')
  })

  it('still goes out when the policies cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    h.region = abroad('DE')
    h.legal.mockRejectedValue(new Error('no policies'))
    expect(await sendOrderConfirmationEmail('lena@example.com', order, items)).toMatchObject({ success: true })
    const mail = h.send.mock.calls.at(-1)![0].html
    expect(mail).not.toContain('Your contract')
    expect(mail).toContain('Shipping: €4.90')
  })
})

describe('order confirmation outside Europe', () => {
  it.each([['India', INDIA_REGION], ['the US', abroad('US')]])('adds nothing in %s and asks for nothing', async (_name, region) => {
    const mail = await html(region)
    expect(mail).toContain('Blue mug')
    for (const added of ['Your contract', 'Payment:</strong>', 'Expected delivery:', 'Shipping:', 'Subtotal:']) expect(mail).not.toContain(added)
    expect(h.legal).not.toHaveBeenCalled()
    expect(askedForOrder()).toBe(false)
  })
})

describe('where to pay', () => {
  const settings = (rows: Record<string, string>) =>
    h.query.mockImplementation(async (_sql: string, [keys]: [string | string[]]) => ({ rows: Object.entries(rows).filter(([key]) => [keys].flat().includes(key)).map(([key, value]) => ({ key, value })) }))

  it('lists the account of a method paid by hand, as the pay page does, until the money is in', async () => {
    settings({})
    h.queryOne.mockImplementation(async (sql: string) => (sql.includes('gateway_response') ? { gateway_response: { method: sepa } } : null))
    const mail = await html(abroad('DE'), { payment_mode: 'manual_method' })
    expect(mail).toMatch(/Pay with SEPA transfer<\/h3>[\s\S]*Account holder<\/td><td><strong>Brezel Haus GmbH<[\s\S]*IBAN<\/td><td><strong>DE89 3704 0044 0532 0130 00<[\s\S]*SWIFT \/ BIC<\/td><td><strong>BEISDEBBXXX<[\s\S]*Amount to pay<\/td><td><strong>€39\.90<[\s\S]*<strong>ORD-1</)
    expect(mail).toContain('Thank you,<br>Lena &amp; team')
    expect(await html(abroad('DE'), { payment_mode: 'manual_method', payment_status: 'paid' })).not.toContain('Account holder')
  })

  it("lists an Indian store's own bank account, and nothing while it has none", async () => {
    settings({ bank_holder_name: 'Asha Rao', bank_account: '12345678901', bank_ifsc: 'hdfc0001234', bank_name: 'HDFC Bank' })
    const mail = await html(INDIA_REGION)
    expect(mail).toMatch(/Pay by bank transfer<\/h3>[\s\S]*Account number<\/td><td><strong>12345678901<[\s\S]*IFSC<\/td><td><strong>HDFC0001234<[\s\S]*Amount to transfer<\/td><td><strong>₹39\.90</)
    expect(mail).not.toContain('>Branch<')
    settings({})
    expect(await html(INDIA_REGION)).not.toContain('Pay by bank transfer')
  })
})

describe('the tax in the order mails', () => {
  const GST = /Taxable Amount|[CSI]GST/
  const vat = { taxable_amount: '33.53', tax_lines: [{ name: 'VAT', rate: 19, taxable: 33.53, amount: 6.37 }], prices_include_tax: true }
  const salesTax = { taxable_amount: '39.90', total_amount: '43.19', tax_lines: [{ name: 'Sales tax', rate: 8.25, taxable: 39.9, amount: 3.29 }], prices_include_tax: false }

  it('names the tax the prices hold, under the total, without GST rows', async () => {
    const mail = await html(abroad('DE'), vat)
    expect(mail).toMatch(/€39\.90<\/h3>\s*<p[^>]*>Including VAT 19%: €6\.37<\/p>/)
    expect(mail).not.toMatch(GST)
    buyer('business')
    expect(await html(abroad('DE'), vat)).toContain('Including VAT 19%: €6.37')
  })

  it('adds a tax that comes on top to the rows above the total', async () => {
    const mail = await html(abroad('US'), salesTax)
    expect(mail).toMatch(/Subtotal: \$40\.00[\s\S]*Shipping: \$4\.90[\s\S]*Sales tax 8\.25%: \$3\.29[\s\S]*\$43\.19<\/h3>/)
    expect(mail).not.toMatch(GST)
  })

  it('tells the staff too', async () => {
    h.region = abroad('DE')
    await sendNewOrderNotification({ ...order, ...vat }, items, null)
    expect(h.send.mock.calls.at(-1)![0].html).toMatch(/Including VAT 19%<\/td><td[^>]*>€6\.37/)
  })

  it('keeps an Indian order’s GST rows', async () => {
    const mail = await html(INDIA_REGION, { taxable_amount: '33.81', cgst_amount: '3.04', sgst_amount: '3.05' })
    expect(mail).toMatch(/Taxable Amount: ₹33\.81[\s\S]*CGST: ₹3\.04[\s\S]*SGST: ₹3\.05/)
    expect(mail).not.toContain('Including')
  })
})
