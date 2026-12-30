import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/messaging/library', () => ({ messagingTenant: vi.fn(), serviceToken: vi.fn() }))
vi.mock('@/lib/payments/wallet', () => ({ FLAGSHIP_TENANT_ID: 'flagship' }))
vi.mock('@/lib/replies/scope', () => ({ currentReplyScope: () => null, recordScopedSend: vi.fn() }))
vi.mock('@/lib/messaging/recipient-locale', () => ({ recipientLocale: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/messaging/abroad', () => ({ reachesAbroad: vi.fn() }))
const store = vi.hoisted(() => ({ address: 'Musterstraße 1, 20095 Hamburg' }))
vi.mock('@/lib/catalog/brand', () => ({
  currentBrandNameAsync: async () => 'Test Store Berlin',
  storeContactLine: async () => 'hello@teststore.example',
  storeAddressLine: async () => store.address,
  storeMailTheme: async () => ({ accent: '#112233' }),
}))

import { brandFields } from '@/lib/shared/send-by-template'

describe('brandFields', () => {
  it("gives a template mail's footer the store's address, as the mails the apps build have it", async () => {
    expect(await brandFields('email')).toEqual({
      brand: 'Test Store Berlin',
      kicker: 'Notifications',
      footer_contact: 'hello@teststore.example',
      footer_address: 'Musterstraße 1, 20095 Hamburg',
      accent: '#112233',
    })
    store.address = ''
    expect((await brandFields('email')).footer_address).toBeUndefined()
    expect(await brandFields('sms')).toEqual({})
  })
})
