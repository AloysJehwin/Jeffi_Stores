import { describe, it, expect, vi, beforeEach } from 'vitest'
import { INDIA_REGION, defaultsForCountry, type StoreRegion } from '@/lib/region/store-region'

// The store config the browser fetches never carries the store's phone number: a store in the EU prints it on its
// legal pages, and nowhere else.

const getSiteControls = vi.hoisted(() => vi.fn())
const getStoreRegion = vi.hoisted(() => vi.fn())

vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls }))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: vi.fn(async () => false) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant: vi.fn(async () => ({ slug: 'brezel' })) }))
vi.mock('@/lib/i18n/content/overlay', () => ({ contentLocaleForRequest: vi.fn(async () => null) }))
vi.mock('@/lib/i18n/content/site-content', () => ({ localizeStorefrontContent: vi.fn(async (content: unknown) => content) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion }))

import { GET } from '@storefront/app/api/(public)/store-config/route'

const abroad = (country: string): StoreRegion => ({ country, isIndia: false, ...defaultsForCountry(country) })
const controls = () => ({
  identity: { name: 'Brezel Haus', email: 'hallo@brezel.example', phone: '+49 89 1234567', web: 'https://brezel.example', logoUrl: '/l.png' },
  flags: { razorpayEnabled: false, upiEnabled: false, codEnabled: true, gstEnabled: false, subscriptionsEnabled: false },
  values: { orderAutoCancelMinutes: 45 },
  storefront: { featuredLimit: 8, newArrivalsLimit: 12, metaTagline: 'tag' },
})

describe('GET /api/store-config: the store’s phone number', () => {
  beforeEach(() => getSiteControls.mockResolvedValue(controls()))

  it.each([
    ['German', abroad('DE')],
    ['British', abroad('GB')],
    ['American', abroad('US')],
    ['Indian', INDIA_REGION],
  ])('is never sent for a %s store', async (_, region) => {
    getStoreRegion.mockResolvedValue(region)
    const body = await (await GET()).json()
    expect(body.region.country).toBe(region.country)
    expect(body.identity.phone).toBe('')
    expect(JSON.stringify(body)).not.toContain('1234567')
  })
})
