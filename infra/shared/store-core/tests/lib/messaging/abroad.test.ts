import { beforeEach, describe, expect, it, vi } from 'vitest'

// SMS and WhatsApp of a store in Germany whose SMS sender is set up for Germany and Austria. Its Site Controls flags
// read off, as outside India they do.
const m = vi.hoisted(() => ({ controls: vi.fn(), region: vi.fn(), post: vi.fn(), sendText: vi.fn(), debit: vi.fn(), email: vi.fn() }))
vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls: m.controls, getFeatureFlags: async () => (await m.controls()).flags }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.region }))
vi.mock('@/lib/catalog/brand', () => ({ storeBaseUrlAsync: async () => 'https://shop.example', storeSignature: async () => ({ name: 'Werkmeister' }) }))
vi.mock('@/lib/shared/customer-links', () => ({ orderUrlByNumber: async () => null }))
vi.mock('@/lib/messaging/short-links', () => ({ smsShortUrl: async (u: string) => u }))
vi.mock('@/lib/messaging/library', () => ({ messagingTenant: async () => ({ tenantId: 't-de', slug: 'werkmeister' }), serviceToken: () => 'token' }))
vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: async () => 'en' }))
vi.mock('@jeffi/resilience', () => ({ resilientFetch: m.post }))
vi.mock('@/lib/shared/message-log', () => ({ logMessage: vi.fn() }))
vi.mock('@/lib/replies/scope', () => ({ currentReplyScope: () => null, recordScopedSend: vi.fn() }))
vi.mock('@/lib/shared/messaging', () => ({
  getWhatsAppProvider: async () => ({ name: 'aws', configured: true, from: '+4930123456', sendText: m.sendText }),
  getSmsProvider: async () => ({ name: 'aws', configured: true, from: 'WERKMEISTER', sendText: m.sendText }),
}))
vi.mock('@/lib/shared/messaging/billing', () => ({ messagingGateAllows: async () => true, debitMessageEstimate: m.debit }))
vi.mock('@/lib/email', () => ({ sendPhoneOTPEmail: m.email }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ getCurrentTenant: () => ({ tenantId: 't-de', country: 'DE' }) }))

import { deliverPhoneOtp } from '@/lib/auth/phone-otp-delivery'
import { orderUpdates, reachesAbroad } from '@/lib/messaging/abroad'
import { INDIA_REGION, parseStoreRegion } from '@/lib/region/store-region'
import { sendCampaignSMS, sendOrderConfirmedSMS } from '@/lib/shared/sms'
import { sendOrderConfirmedWhatsApp, sendWhatsAppDirect } from '@/lib/shared/whatsapp'
import { ABROAD_COUNTRIES, abroadPriceInr } from '@jeffi/pricing'

const BERLIN = '+4915112345678'
const flags = { smsEnabled: false, whatsappEnabled: false }
const sent = () => m.post.mock.calls.map(c => JSON.parse(c[2].body))

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  m.region.mockResolvedValue(parseStoreRegion({ store_country: 'DE', store_currency: 'EUR' }))
  m.controls.mockResolvedValue({ flags, reach: { sms: ['DE', 'AT'], whatsapp: [...ABROAD_COUNTRIES] } })
  m.post.mockResolvedValue({ ok: true, json: async () => ({ id: 'm1', status: 'sent' }) })
  m.sendText.mockResolvedValue('wamid-1')
  m.email.mockResolvedValue({ success: true })
})

describe('the channel a shopper chooses for order updates', () => {
  const shopper = { phone: BERLIN, phone_verified: true, notification_channel: 'sms' }

  it('is one the store has a number for and that reaches their verified phone', async () => {
    expect(await orderUpdates(shopper)).toEqual({ channel: 'sms', offered: ['sms', 'whatsapp'], reachable: ['sms', 'whatsapp'] })
    expect(await orderUpdates({ ...shopper, phone: '+33612345678' })).toEqual({ channel: 'email', offered: ['sms', 'whatsapp'], reachable: ['whatsapp'] })
    for (const none of [{ ...shopper, phone_verified: false }, { ...shopper, phone: null }]) {
      expect(await orderUpdates(none)).toEqual({ channel: 'email', offered: ['sms', 'whatsapp'], reachable: [] })
    }
  })

  it('is not asked for where the store has no number, nor in India', async () => {
    m.controls.mockResolvedValue({ flags, reach: { sms: [], whatsapp: [] } })
    expect(await orderUpdates(shopper)).toBeNull()
    m.controls.mockResolvedValue({ flags: { smsEnabled: true, whatsappEnabled: true } })
    expect(await orderUpdates(shopper)).toBeNull()
  })
})

describe('order updates of a store abroad', () => {
  it('go by SMS to the countries its sender reaches, with the total in its own currency', async () => {
    expect(await sendOrderConfirmedSMS({ phone: BERLIN, orderNumber: 'ORD-1', total: 1503.9 })).toBe(true)
    expect(sent()[0]).toMatchObject({ channel: 'sms', to: BERLIN, template: 'order/confirmed', variables: { store_name: 'Werkmeister', total: '1,503.90' } })
    expect(await sendOrderConfirmedSMS({ phone: '+33612345678', orderNumber: 'ORD-1', total: 5 })).toBe(false)
    expect(await sendOrderConfirmedSMS({ phone: '9876543210', orderNumber: 'ORD-1', total: 5 })).toBe(false)
    expect(m.post).toHaveBeenCalledTimes(1)
  })

  it('go by WhatsApp to any country with a price', async () => {
    expect(await sendOrderConfirmedWhatsApp({ phone: '+33612345678', orderNumber: 'ORD-1', total: 1503.9 })).toBe(true)
    expect(sent()[0]).toMatchObject({ channel: 'whatsapp', variables: { '1': 'ORD-1', '2': '€1,503.90' } })
  })

  it('stay off without a number of its own, or with the switch off', async () => {
    m.controls.mockResolvedValue({ flags, reach: { sms: [], whatsapp: [] } })
    expect(await sendOrderConfirmedSMS({ phone: BERLIN, orderNumber: 'ORD-1', total: 5 })).toBe(false)
    expect(await sendOrderConfirmedWhatsApp({ phone: BERLIN, orderNumber: 'ORD-1', total: 5 })).toBe(false)
    expect(m.post).not.toHaveBeenCalled()
  })

  it('carry no marketing', async () => {
    expect(await sendCampaignSMS({ phone: BERLIN, body: 'Sale!', kind: 'promo_offer' })).toBe(false)
    expect(m.sendText).not.toHaveBeenCalled()
  })
})

it("charges an answer in a WhatsApp chat at the customer's country's price", async () => {
  expect(await sendWhatsAppDirect({ phone: '+33612345678', text: 'On its way.' })).toBe('wamid-1')
  expect(m.debit).toHaveBeenCalledWith({ channel: 'whatsapp', providerSid: 'wamid-1', provider: 'aws', priceInr: abroadPriceInr('whatsapp', 'FR') })
})

describe('a code to confirm a phone number', () => {
  it('goes to a number the store reaches by WhatsApp, else by SMS, else by email', async () => {
    expect(await deliverPhoneOtp({ phone: BERLIN, otp: '123456', email: 'a@b.test' })).toBe('whatsapp')
    m.controls.mockResolvedValue({ flags, reach: { sms: ['DE'], whatsapp: [] } })
    expect(await deliverPhoneOtp({ phone: BERLIN, otp: '123456', email: 'a@b.test' })).toBe('sms')
    expect(await deliverPhoneOtp({ phone: '+33612345678', otp: '123456', email: 'a@b.test' })).toBe('email')
  })
})

it('an Indian store has no reach to other countries', async () => {
  m.region.mockResolvedValue(INDIA_REGION)
  m.controls.mockResolvedValue({ flags })
  expect(await reachesAbroad('sms', BERLIN)).toBe(false)
  m.controls.mockRejectedValue(new Error('no database'))
  expect(await reachesAbroad('sms', BERLIN)).toBe(false)
})
