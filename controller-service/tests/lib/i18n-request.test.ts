// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Whose words a page reads: a preview of a store abroad reads the neutral ones, everything else India's.

const h = vi.hoisted(() => ({ path: null as string | null, studio: vi.fn(), store: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.path ? { 'x-pathname': h.path } : {}) }))
vi.mock('@/lib/i18n/resolve-locale', () => ({ resolveRequestLocale: async () => 'en' }))
vi.mock('@controller/lib/region/draft-region', () => ({ studioSessionRegion: h.studio }))
vi.mock('@controller/lib/store-preview/store', () => ({ previewStoreRegion: h.store }))

import config from '@controller/i18n/request'
import { signupRegion } from '@controller/lib/region/tenant-region'

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA'
/** "Enter pincode" on a product page, as the page at `path` reads it. */
async function pincode(path: string | null): Promise<string> {
  h.path = path
  const { messages } = (await (config as unknown as (p: object) => Promise<{ messages: any }>)({ requestLocale: Promise.resolve(undefined) }))
  return messages.storefront.siteProduct.preview.enterPincode
}

beforeEach(() => {
  h.studio.mockReset().mockResolvedValue(null)
  h.store.mockReset().mockResolvedValue(null)
})

describe("the controller's request config", () => {
  it('reads the words of the store a preview shows', async () => {
    h.store.mockImplementation(async (token: string) => (token === TOKEN ? signupRegion({ country: 'DE' }) : null))
    expect(await pincode(`/store-preview/${TOKEN}/products/leather-journal`)).toBe('Enter postcode')
    expect(await pincode('/store-preview/unknown')).toBe('Enter pincode')
    h.studio.mockResolvedValue(signupRegion({ country: 'DE' }))
    expect(await pincode('/onboard/studio/preview/session-1/home')).toBe('Enter postcode')
    expect(h.studio).toHaveBeenCalledWith('session-1')
  })

  it("reads India's everywhere else, and when the preview can't be read", async () => {
    expect(await pincode('/pricing')).toBe('Enter pincode')
    expect(await pincode(null)).toBe('Enter pincode')
    expect(h.store).not.toHaveBeenCalled()
    h.store.mockRejectedValue(new Error('db down'))
    expect(await pincode(`/store-preview/${TOKEN}`)).toBe('Enter pincode')
  })
})
