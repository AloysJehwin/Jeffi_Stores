// The order email's amounts and days for a store abroad: its currency's decimals, its time zone. India reads as before.
import { describe, it, expect, vi } from 'vitest'

const db = vi.hoisted(() => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn() }))
vi.mock('@/lib/shared/db', () => db)
vi.mock('@/lib/shared/customer-links', () => ({ orderUrl: vi.fn(async () => 'https://acme/orders/o1') }))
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

const order = {
  id: 'o1', order_number: 'ORD-1', status: 'shipped', payment_status: 'paid', user_id: 'u1',
  // 20:00 UTC: already 2 May in India and Japan, still 1 May in Berlin.
  created_at: '2026-05-01T20:00:00Z', total_amount: '1234567.5',
  customer_name: 'Cara Lee', customer_email: 'c@acme.test', u_email: null, u_first: null, u_last: null,
  tracking_url: null, awb_number: null, tracking_number: null, delhivery_shipment_id: null, courier_name: null, shipping_provider: null,
  edd: '2026-05-10', address: null, payment_link_url: null, payment_link_status: null, refund: '100',
}

async function extraIn(region: unknown, locale = 'en') {
  store.region = region
  store.locale = locale
  db.queryOne.mockResolvedValueOnce(order)
  db.queryMany.mockResolvedValueOnce([])
  await orderMailVars('o1')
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
})
