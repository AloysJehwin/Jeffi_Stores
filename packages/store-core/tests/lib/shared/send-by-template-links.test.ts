import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const sent = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@jeffi/resilience', () => ({ resilientFetch: sent.fetch }))
vi.mock('@/lib/messaging/library', () => ({ messagingTenant: vi.fn(async () => ({ tenantId: 't1', slug: 'acme' })), serviceToken: vi.fn(() => 'tok') }))
vi.mock('@/lib/payments/wallet', () => ({ FLAGSHIP_TENANT_ID: 'flagship' }))
vi.mock('@/lib/replies/scope', () => ({ currentReplyScope: () => null, recordScopedSend: vi.fn() }))
vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: vi.fn(async () => 'en') }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/messaging/abroad', () => ({ reachesAbroad: vi.fn(async () => false) }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({ smsEnabled: true, whatsappEnabled: true }) }))
vi.mock('@/lib/catalog/brand', () => ({
  currentBrandNameAsync: async () => 'Acme',
  storeContactLine: async () => '',
  storeAddressLine: async () => '',
  storeMailTheme: async () => ({ accent: '' }),
}))

import { sendByTemplate } from '@/lib/shared/send-by-template'

const A = 'https://admin-acme.example.in'
const body = () => JSON.parse(sent.fetch.mock.calls.at(-1)![2].body)

beforeEach(() => {
  vi.stubEnv('PLATFORM_ROOT_DOMAIN', 'example.in')
  sent.fetch.mockReset()
  sent.fetch.mockResolvedValue({ ok: true, json: async () => ({ id: 'm1', status: 'sent' }) })
})
afterEach(() => vi.unstubAllEnvs())

describe('sendByTemplate and links into the admin', () => {
  it('sends WhatsApp links and buttons through the hand-over page', async () => {
    await sendByTemplate({ channel: 'whatsapp', to: '+910000000000', slug: 'staff_new_order', audience: 'admin', variables: { order: 'A-12', link: `${A}/orders/o1` }, buttonUrl: `${A}/orders/o1` })
    expect(body().variables).toEqual({ order: 'A-12', link: `${A}/open?to=/orders/o1` })
    expect(body().button_url).toBe(`${A}/open?to=/orders/o1`)
  })

  it('does the same for a template mail, and leaves the shop links alone', async () => {
    await sendByTemplate({ channel: 'email', to: 'owner@acme.example', slug: 'staff_new_order', variables: { link: `${A}/orders/o1`, shop: 'https://acme.example.in/' } })
    expect(body().variables).toEqual({ link: `${A}/open?to=/orders/o1`, shop: 'https://acme.example.in/' })
  })

  it('keeps an SMS as it is, where a longer link can cost one part more', async () => {
    await sendByTemplate({ channel: 'sms', to: '+910000000000', slug: 'staff_new_order', variables: { link: `${A}/orders/o1` } })
    expect(body().variables).toEqual({ link: `${A}/orders/o1` })
  })
})
