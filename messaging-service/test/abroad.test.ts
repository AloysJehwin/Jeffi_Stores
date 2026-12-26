import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A store in Germany (its own store DB says so) sending SMS and WhatsApp; Amazon, the wallet and the tables are stand-ins.
const rows = new Map<string, any>()
const senders = new Map<string, any>() // channel → its tenant_messaging_senders row
let settings: Record<string, string> = {}
const query = vi.hoisted(() => vi.fn())
vi.mock('../src/db.js', () => ({
  db: { query },
  q: vi.fn(async () => []),
  one: vi.fn(async (sql: string, params: any[]) => {
    if (sql.startsWith('SELECT * FROM messages')) return rows.get(params[0])
    if (sql.startsWith('SELECT id, tenant_id, to_address, status FROM messages')) return [...rows.values()].find(r => r.provider_ref === params[0] && r.metadata.country)
    if (sql.startsWith('UPDATE messages SET status=$2')) {
      const r = rows.get(params[0])
      if (r.status === params[1]) return undefined
      return Object.assign(r, { status: params[1], error: params[2] ?? r.error })
    }
    return undefined
  }),
}))
vi.mock('../src/pools.js', () => ({
  poolsForTenant: vi.fn(async () => {
    const tenant = { query: vi.fn(async (sql: string) => ({ rows: sql.includes('FROM site_settings') ? Object.entries(settings).map(([key, value]) => ({ key, value })) : [] })) }
    return { pool: tenant, pools: { tenant, platform: tenant } }
  }),
}))
vi.mock('../src/templates-v2.js', async orig => ({ ...(await orig<any>()), findBySlugWithDefaults: vi.fn(), liveVersion: vi.fn().mockResolvedValue(null) }))
vi.mock('@jeffi/wallet', () => ({ debit: vi.fn(), trueUp: vi.fn() }))
vi.mock('../src/providers/email.js', () => ({ sendEmail: vi.fn() }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn(async () => 'aws'), smsDltEntityId: vi.fn(async () => 'PE1') }))
const { awsSend } = vi.hoisted(() => ({ awsSend: vi.fn() }))
vi.mock('@aws-sdk/client-pinpoint-sms-voice-v2', () => ({
  PinpointSMSVoiceV2Client: class { send = awsSend },
  SendTextMessageCommand: class { constructor(public input: any) {} },
}))
vi.mock('@aws-sdk/client-socialmessaging', async orig => ({
  ...(await orig<any>()),
  SocialMessagingClient: class { send = awsSend },
  SendWhatsAppMessageCommand: class { constructor(public input: any) {} },
}))

import { setUsdInr } from '@jeffi/pricing'
import * as wallet from '@jeffi/wallet'
import { abroadCharge, countriesOf, eventPriceUsd, isServiceMessage } from '../src/abroad'
import { encryptToken } from '../src/cipher'
import { applySmsEvent } from '../src/delivery'
import { smsAbroad } from '../src/render'
import { sendMessage } from '../src/send'
import { findBySlugWithDefaults } from '../src/templates-v2'

const sender = (over: Record<string, unknown> = {}) => ({ tenantId: 't', channel: 'sms', provider: 'aws', audience: 'customer', sender: 'WERKMEISTER', config: { region: 'eu-central-1', countries: 'DE,AT' }, ...over }) as any
const template = (slug: string, body: string, category: string, extra: Record<string, unknown> = {}) => ({
  family: { tenant_id: '00000000-0000-0000-0000-000000000000', slug, category },
  template: { id: 'tpl' },
  variant: { id: 'v', locale: 'en', provider_ref: null, aws_ref: null, meta_category: null, ...extra },
  version: { subject: null, body, blocks: null, layout: 'store' },
}) as any

let n = 0
let store = ''
beforeEach(() => {
  process.env.SOCIAL_TOKEN_ENC_KEY = 'a'.repeat(64)
  setUsdInr({ rate: 90, source: 'test', fetchedAt: new Date().toISOString() })
  // A new store each time: its settings, senders and variables are cached for 30 seconds.
  store = `de-${++n}`
  settings = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin', business_name: 'Werkmeister' }
  rows.clear()
  senders.clear()
  senders.set('sms', { audience: 'customer', provider: 'aws', sender: 'WERKMEISTER', config_enc: encryptToken(JSON.stringify({ region: 'eu-central-1', countries: 'DE,AT' })) })
  query.mockReset().mockImplementation(async (sql: string, params: any[] = []) => {
    if (sql.includes('FROM tenant_messaging_senders\n        WHERE tenant_id')) return { rows: [senders.get(params[1])].filter(Boolean) }
    if (sql.includes('messaging_addon')) return { rows: [{ messaging_addon: 'both', messaging_addon_until: null, senders: ['sms', 'whatsapp'], central: false }] }
    if (sql.startsWith('INSERT INTO messages')) {
      const [id, tenant_id, , , channel, to_address, from_address, template_slug, , body, price_inr, , metadata] = params
      rows.set(id, { id, tenant_id, channel, to_address, from_address, template_slug, body, price_inr, charged_inr: 0, status: 'queued', provider_ref: null, metadata })
    } else if (sql.startsWith("UPDATE messages SET status='sent'")) Object.assign(rows.get(params[0]), { status: 'sent', provider: params[1], provider_ref: params[2], charged_inr: params[3] })
    else if (sql.startsWith('UPDATE messages SET charged_inr')) rows.get(params[0]).charged_inr = params[1]
    return { rows: [], rowCount: 1 }
  })
  vi.mocked(wallet.debit).mockReset().mockResolvedValue({ ok: true, charged: true, balance: 100 } as any)
  vi.mocked(wallet.trueUp).mockReset()
  vi.mocked(findBySlugWithDefaults).mockReset().mockResolvedValue(null)
  awsSend.mockReset().mockResolvedValue({ MessageId: 'aws-1' })
})
afterEach(() => {
  delete process.env.SOCIAL_TOKEN_ENC_KEY
})

const send = (body: Record<string, unknown>, ctx: Record<string, unknown> = {}) => sendMessage({ tenantId: store, ...ctx }, { channel: 'sms', to: '+4915112345678', ...body } as any)

describe('an SMS from a store abroad', () => {
  it("goes out from the store's own sender and costs the destination's price", async () => {
    const m = await send({ body: 'Your parcel is on its way.' })
    expect(m).toMatchObject({ status: 'sent', from_address: 'WERKMEISTER', metadata: { country: 'DE', parts: 1 } })
    expect(awsSend.mock.calls[0][0].input).toEqual({ DestinationPhoneNumber: '+4915112345678', OriginationIdentity: 'WERKMEISTER', MessageBody: 'Your parcel is on its way.', MessageType: 'TRANSACTIONAL' })
    // $0.10719 × 90 and 40% on top.
    expect(vi.mocked(wallet.debit).mock.calls[0][0]).toMatchObject({ tenantId: store, category: 'sms', amountInr: 13.51 })
  })

  it('costs each part of a long text', async () => {
    await send({ body: 'a'.repeat(200) })
    expect(vi.mocked(wallet.debit).mock.calls[0][0].amountInr).toBe(27.01)
  })

  it("puts the store's currency and name where India's registered text has its own", async () => {
    vi.mocked(findBySlugWithDefaults).mockResolvedValue(template('order/confirmed', '{{store_name}}: Order #{{order_number}} confirmed. Rs. {{total}}. - Jeffi Stores', 'transactional'))
    const m = await send({ template: 'order/confirmed', variables: { order_number: '7', total: '1,503.90' } })
    expect(m.body).toBe('Werkmeister: Order #7 confirmed. €1,503.90. - Werkmeister')
  })

  it('reaches only the countries the sender is set up for', async () => {
    await expect(send({ to: '+33612345678', body: 'x' })).rejects.toMatchObject({ status: 422, code: 'country_not_served' })
    await expect(send({ to: '+919876543210', body: 'x' })).rejects.toMatchObject({ code: 'country_not_served' })
    expect(wallet.debit).not.toHaveBeenCalled()
    expect(awsSend).not.toHaveBeenCalled()
  })

  it('needs a sender that is set up for other countries, in the API space too', async () => {
    senders.set('sms', { audience: 'customer', provider: 'aws', sender: 'JEFFIS', config_enc: encryptToken(JSON.stringify({ credentials: 'platform' })) })
    await expect(send({ body: 'x' })).rejects.toMatchObject({ status: 409, code: 'channel_disabled' })
    await expect(send({ body: 'x' }, { tenantId: `${store}-api`, space: 'api' })).rejects.toMatchObject({ status: 409, code: 'channel_disabled' })
  })

  it('stays off with the switch in Site Controls', async () => {
    settings.feature_sms_enabled = 'false'
    await expect(send({ body: 'x' })).rejects.toMatchObject({ status: 409, code: 'channel_disabled' })
  })

  it('carries no marketing', async () => {
    for (const category of ['marketing', 'automation']) {
      vi.mocked(findBySlugWithDefaults).mockResolvedValue(template('winback', 'We miss you!', category))
      await expect(send({ template: 'winback' })).rejects.toMatchObject({ status: 422, code: 'marketing_not_allowed' })
    }
    await expect(send({ body: '20% off today', metadata: { kind: 'campaign' } })).rejects.toMatchObject({ status: 422, code: 'marketing_not_allowed' })
    expect(awsSend).not.toHaveBeenCalled()
  })
})

describe('a WhatsApp message from a store abroad', () => {
  const whatsapp = (over: Record<string, unknown> = {}) => send({ channel: 'whatsapp', template: 'order/shipped', variables: { 1: '7' }, ...over })
  beforeEach(() => {
    senders.set('whatsapp', { audience: 'customer', provider: 'aws', sender: '+4930123456', config_enc: encryptToken(JSON.stringify({ region: 'eu-central-1', whatsapp_phone_number_id: 'phone-1' })) })
    awsSend.mockResolvedValue({ messageId: 'wamid-1' })
  })

  it("goes to any country with a price, at Meta's rate there and Amazon's fee", async () => {
    vi.mocked(findBySlugWithDefaults).mockResolvedValue(template('order/shipped', 'Order {{1}} is on its way.', 'transactional', { aws_ref: 'aws:order_shipped:en', meta_category: 'UTILITY' }))
    const m = await whatsapp({ to: '+33612345678' })
    expect(m).toMatchObject({ status: 'sent', from_address: '+4930123456', metadata: { country: 'FR', parts: 1 } })
    // ($0.0226 + $0.005) × 90 and 40% on top.
    expect(vi.mocked(wallet.debit).mock.calls[0][0].amountInr).toBe(3.48)
  })

  it('refuses a marketing template, a raw reference, and one approved with rupees', async () => {
    vi.mocked(findBySlugWithDefaults).mockResolvedValue(template('promo/offer', 'Offer {{1}}', 'marketing', { aws_ref: 'aws:promo:en', meta_category: 'MARKETING' }))
    await expect(whatsapp()).rejects.toMatchObject({ code: 'marketing_not_allowed' })
    await expect(send({ channel: 'whatsapp', provider_ref: 'aws:any:en' })).rejects.toMatchObject({ code: 'marketing_not_allowed' })
    vi.mocked(findBySlugWithDefaults).mockResolvedValue(template('order/paid', 'Paid ₹{{1}}', 'transactional', { aws_ref: 'aws:paid:en', meta_category: 'UTILITY' }))
    await expect(whatsapp()).rejects.toMatchObject({ code: 'template_in_rupees' })
    expect(awsSend).not.toHaveBeenCalled()
  })
})

describe("Amazon's delivery event", () => {
  it('replaces the list price with what Amazon charged, plus the margin', async () => {
    const m = await send({ body: 'hello' })
    expect(await applySmsEvent({ message_id: 'aws-1', status: 'delivered', price: 9582, carrier_fee: 0 })).toBe(true)
    // $0.09582 × 90 and 40% on top.
    expect(vi.mocked(wallet.trueUp).mock.calls[0][0]).toMatchObject({ tenantId: store, amountInr: 12.07, externalRef: `pub:${m.id}` })
    expect(rows.get(m.id)).toMatchObject({ status: 'delivered', charged_inr: 12.07 })
  })

  it('refunds a message that was not delivered, and a later price does not charge it again', async () => {
    const m = await send({ body: 'hello' }, { internal: false })
    await applySmsEvent({ message_id: 'aws-1', status: 'failed', price: 9582, reason: 'Unreachable' })
    expect(vi.mocked(wallet.trueUp).mock.calls[0][0]).toMatchObject({ amountInr: 0.5, externalRef: `pub:${m.id}` })
    vi.mocked(wallet.trueUp).mockClear()
    await applySmsEvent({ message_id: 'aws-1', status: 'sent', price: 9582 })
    expect(wallet.trueUp).not.toHaveBeenCalled()
  })

  it('leaves a message it does not know, or an Indian one, alone', async () => {
    expect(await applySmsEvent({ message_id: 'other', status: 'delivered', price: 400 })).toBe(false)
    expect(wallet.trueUp).not.toHaveBeenCalled()
  })

  it("reads both of Amazon's units", () => {
    expect(eventPriceUsd(645, 300)).toBeCloseTo(0.00945, 8)
    expect(eventPriceUsd(0.00774, 0.00421)).toBeCloseTo(0.01195, 8)
    expect(eventPriceUsd(undefined, 'x')).toBe(0)
  })
})

describe('the rules', () => {
  it('knows which countries a sender reaches', () => {
    expect(countriesOf(sender())).toEqual(['DE', 'AT'])
    expect(countriesOf(sender({ provider: 'twilio' }))).toEqual([])
    expect(countriesOf(sender({ config: { region: 'eu-central-1' } }))).toEqual([])
    expect(countriesOf(sender({ channel: 'whatsapp' }))).toContain('FR')
    expect(countriesOf(sender({ channel: 'whatsapp', audience: 'inbox' }))).toEqual([])
    expect(countriesOf(null)).toEqual([])
  })

  it('charges nothing on a number Meta bills to the store, and reads a number written the national way', () => {
    expect(abroadCharge(sender({ channel: 'whatsapp', provider: 'meta' }), '+4915112345678', 'x', 'DE')).toEqual({ country: 'DE', parts: 1, priceInr: 0 })
    expect(abroadCharge(sender(), '01511 2345678', 'x', 'DE')?.country).toBe('DE')
  })

  it('tells a service message from marketing', () => {
    expect([isServiceMessage('sms', 'transactional'), isServiceMessage('sms', 'otp'), isServiceMessage('sms', 'marketing')]).toEqual([true, true, false])
    expect([isServiceMessage('whatsapp', 'UTILITY'), isServiceMessage('whatsapp', 'AUTHENTICATION'), isServiceMessage('whatsapp', 'MARKETING'), isServiceMessage('whatsapp', null)]).toEqual([true, true, false, false])
  })

  it("swaps only India's signs and signature", () => {
    expect(smsAbroad('Paid Rs. {{total}}, ₹{{fee}} fee, Rs. 500 off. - Jeffi Stores', 'GBP')).toBe('Paid £{{total}}, £{{fee}} fee, Rs. 500 off. - {{store_name}}')
  })
})
