import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ addon: vi.fn(), line: vi.fn(), reach: vi.fn() }))
vi.mock('@/lib/billing/messaging-addon', () => ({
  getMessagingAddon: m.addon,
  getMessagingAddonPricing: async () => ({ priceInr: 299 }),
  invalidateMessagingEntitlement: vi.fn(),
  messagingEntitlement: async () => ({}),
}))
vi.mock('@/lib/billing/requested-addons', () => ({ getRequestedAddons: async () => [] }))
vi.mock('@/lib/messaging/tenant-senders', () => ({ customerReach: m.reach }))
vi.mock('@controller/lib/billing/subscription', () => ({ lineBillingState: m.line }))

import { messagingAddonOffer } from '@controller/lib/ecom/messaging-addon-state'

beforeEach(() => {
  m.addon.mockResolvedValue({ tier: 'none', active: false })
  m.line.mockResolvedValue({ lineStatus: null })
  m.reach.mockResolvedValue({ sms: [], whatsapp: [] })
})

describe('messagingAddonOffer', () => {
  it('offers the add-on to every store in India', async () => {
    expect(await messagingAddonOffer('t-1', true)).toMatchObject({ priceInr: 299 })
  })

  it('offers it abroad only once a number of the store itself is bound', async () => {
    expect(await messagingAddonOffer('t-1', false)).toBeNull()
    m.reach.mockResolvedValue({ sms: ['DE'], whatsapp: [] })
    expect(await messagingAddonOffer('t-1', false)).toMatchObject({ priceInr: 299 })
  })

  it('keeps the card of a store abroad that has the add-on', async () => {
    m.line.mockResolvedValue({ lineStatus: 'ending' })
    expect(await messagingAddonOffer('t-1', false)).toMatchObject({ lineStatus: 'ending' })
  })
})
