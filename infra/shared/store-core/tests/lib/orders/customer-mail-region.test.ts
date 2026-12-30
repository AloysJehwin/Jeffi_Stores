// The order email's amounts and days for a store abroad: its currency's decimals, its time zone. India reads as before.
import { describe, it, expect, vi } from 'vitest'

const db = vi.hoisted(() => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/shared/customer-links', () => ({ orderUrl: vi.fn(async () => 'https://acme/orders/o1'), orderUrlById: vi.fn(async () => 'https://acme/orders/o1') }))
const sent = vi.hoisted(() => ({ sendByTemplate: vi.fn(async (_: { variables: Record<string, string> }) => ({ status: 'sent' })) }))
vi.mock('@/lib/shared/send-by-template', () => sent)
const vars = vi.hoisted(() => ({ resolveTemplateVariables: vi.fn(async (a: any) => ({ ...a.extra })) }))
vi.mock('@/lib/templates/variables', () => vars)
vi.mock('@/lib/templates/variables-shared', () => ({ findTokenKeys: () => [] }))
vi.mock('@/lib/messaging/library', () => ({ listPageTemplates: vi.fn(async () => []) }))
vi.mock('@/lib/messaging/placements', () => ({ PAGES: { order: { scenarios: [] } }, scenarioOf: () => null, scenarioFits: () => true }))
const store = vi.hoisted(() => ({ region: null as unknown, locale: 'en' }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: async () => ({ defaultLocale: store.locale, enabled: [store.locale] }) }))

import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { orderMailVars } from '@/lib/orders/customer-mail'
import { sendAddressChangeDecisionEmail } from '@/lib/shared/address-change-email'

const order = {
  id: 'o1', order_number: 'ORD-1', status: 'shipped', payment_status: 'paid', user_id: 'u1',
  // 20:00 UTC: already 2 May in India and Japan, still 1 May in Berlin.
  created_at: '2026-05-01T20:00:00Z', total_amount: '1234567.5',
  customer_name: 'Cara Lee', customer_email: 'c@acme.test', u_email: null, u_first: null, u_last: null,
  tracking_url: null, awb_number: null, tracking_number: null, delhivery_shipment_id: null, courier_name: null, shipping_provider: null,
  edd: '2026-05-10', address: null, payment_link_url: null, payment_link_status: null, return_status: null, return_asked: null, back: '100',
}

async function extraIn(region: unknown, locale = 'en', address: object | null = null, over: object = {}) {
  store.region = region
  store.locale = locale
  db.queryOne.mockResolvedValueOnce({ ...order, address, ...over })
  db.queryMany.mockResolvedValueOnce([])
  await orderMailVars('o1', { usesPaymentLink: true, createPaymentLink: false })
  return vars.resolveTemplateVariables.mock.calls.at(-1)![0].extra!
}

describe('orderMailVars in the store region', () => {
  it('writes amounts at the currency decimals and days in the store zone; an Indian store reads as before', async () => {
    // India keeps English and Indian grouping whatever the store's language.
    expect(await extraIn(INDIA_REGION, 'hi')).toMatchObject({
      total: '12,34,567.50', refund_amount: '100.00', order_date: '2 May 2026', expected_delivery: '10 May 2026',
    })
    expect(await extraIn({ country: 'DE', isIndia: false, ...defaultsForCountry('DE') })).toMatchObject({
      total: '1,234,567.50', refund_amount: '100.00', order_date: '1 May 2026', expected_delivery: '10 May 2026',
    })
    expect(await extraIn({ country: 'JP', isIndia: false, ...defaultsForCountry('JP') })).toMatchObject({
      total: '1,234,568', refund_amount: '100', order_date: '2 May 2026', expected_delivery: '10 May 2026',
    })
  })

  it('sends a customer abroad to the order page to pay, where an Indian store makes a payment link', async () => {
    const germany = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const unpaid = { payment_status: 'unpaid' }
    expect((await extraIn(germany, 'en', null, unpaid)).payment_url).toBe('https://acme/orders/o1')
    expect((await extraIn(germany)).payment_url).toBe('')
    expect((await extraIn(INDIA_REGION, 'en', null, unpaid)).payment_url).toBe('(a payment link is created when you send)')
    expect((await extraIn(INDIA_REGION, 'en', null, { ...unpaid, payment_link_status: 'created', payment_link_url: 'https://rzp.io/i/x' })).payment_url).toBe('https://rzp.io/i/x')
  })

  it('writes the delivery address with its country abroad; an Indian store reads as before', async () => {
    const germany = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    const paris = { full_name: 'Cara Lee', address_line1: '5 Rue de Rivoli', city: 'Paris', state: '', postal_code: '75001', country: 'France', country_code: 'FR' }
    expect((await extraIn(germany, 'en', paris)).delivery_address).toBe('Cara Lee, 5 Rue de Rivoli, 75001 Paris, France')
    // In the language its amounts and days are written in.
    expect((await extraIn(germany, 'de', paris)).delivery_address).toBe('Cara Lee, 5 Rue de Rivoli, 75001 Paris, Frankreich')
    // No address (a digital order) names no country.
    expect((await extraIn(germany)).delivery_address).toBe('')
    const pune = { full_name: 'Asha Rao', address_line1: '1 MG Road', city: 'Pune', state: 'Maharashtra', postal_code: '411001', country: 'India', country_code: 'IN' }
    expect((await extraIn(INDIA_REGION, 'en', pune)).delivery_address).toBe('Asha Rao, 1 MG Road, Pune, Maharashtra, 411001')
  })
})

describe('the mail about a changed delivery address', () => {
  it("writes the town in the country's own order; an Indian address reads as before", async () => {
    const block = async (region: unknown, address: object) => {
      store.region = region
      await sendAddressChangeDecisionEmail({
        customerEmail: 'c@acme.test', customerName: 'Cara', orderNumber: 'ORD-1', orderId: 'o1', decision: 'approved',
        newAddress: { full_name: 'Cara Lee', phone: '', address_line2: null, landmark: null, country: null, ...address } as any,
      })
      return sent.sendByTemplate.mock.calls.at(-1)![0].variables.address_block
    }
    const germany = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    expect(await block(germany, { address_line1: 'Umzugsallee 9', city: 'München', state: '', postal_code: '80331' })).toBe('Cara Lee, Umzugsallee 9, 80331 München')
    expect(await block(INDIA_REGION, { address_line1: '1 MG Road', city: 'Pune', state: 'Maharashtra', postal_code: '411001' })).toBe('Cara Lee, 1 MG Road, Pune, Maharashtra 411001')
  })
})
