import { describe, it, expect, vi, beforeEach } from 'vitest'

const getSiteControls = vi.hoisted(() => vi.fn())
const storefrontAiAllowed = vi.hoisted(() => vi.fn())
const resolveTenant = vi.hoisted(() => vi.fn())
const contentLocaleForRequest = vi.hoisted(() => vi.fn())
const localizeStorefrontContent = vi.hoisted(() => vi.fn())
const US = vi.hoisted(() => ({ country: 'US', currency: 'USD', timeZone: 'America/New_York', taxRegime: 'none', fyStartMonth: 1, isIndia: false }))
const getStoreRegion = vi.hoisted(() => vi.fn(async () => US))
const deliveryIsExtra = vi.hoisted(() => vi.fn(async () => false))

vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls }))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenant }))
vi.mock('@/lib/i18n/content/overlay', () => ({ contentLocaleForRequest }))
vi.mock('@/lib/i18n/content/site-content', () => ({ localizeStorefrontContent }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion }))
vi.mock('@/lib/shipping/zones-load', () => ({ deliveryIsExtra }))

import { GET } from '@storefront/app/api/(public)/store-config/route'

const controls = () => ({
  identity: { name: 'Acme', email: 'a@b.c', phone: '1', web: 'https://a', logoUrl: '/l.png', secretField: 'x' },
  flags: { razorpayEnabled: true, upiEnabled: false, codEnabled: true, gstEnabled: true, subscriptionsEnabled: false, hiddenFlag: 1 },
  values: { orderAutoCancelMinutes: 45, smtpPassword: 'leak' },
  storefront: { featuredLimit: 8, newArrivalsLimit: 12, metaTagline: 'tag' },
})

describe('GET /api/store-config', () => {
  beforeEach(() => {
    getSiteControls.mockResolvedValue(controls())
    storefrontAiAllowed.mockResolvedValue(true)
    resolveTenant.mockResolvedValue({ slug: 'acme' })
    contentLocaleForRequest.mockResolvedValue(null)
    localizeStorefrontContent.mockImplementation(async (content: unknown) => content)
  })

  it('returns the public config uncached, without unlisted fields', async () => {
    const res = await GET()
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    const body = await res.json()
    expect(body).toMatchObject({
      slug: 'acme',
      identity: { name: 'Acme', logoUrl: '/l.png' },
      flags: { razorpayEnabled: true, upiEnabled: false, aiStorefrontEnabled: true },
      orderAutoCancelMinutes: 45,
      storefront: { featuredLimit: 8, metaTagline: 'tag' },
    })
    expect(JSON.stringify(body)).not.toContain('leak')
    expect(body.flags).not.toHaveProperty('hiddenFlag')
    expect(body.identity).not.toHaveProperty('secretField')
  })

  it('gives the app the store’s own address and opening hours, none of anybody else’s', async () => {
    expect((await (await GET()).json()).identity).toMatchObject({ address: '', hours: [] })
    const c = controls()
    getSiteControls.mockResolvedValue({ ...c, identity: { ...c.identity, address: 'Teststrasse 1, 10115 Berlin' }, storefront: { ...c.storefront, businessHours: 'Mon-Fri: 9-18\nSunday: Closed' } })
    expect((await (await GET()).json()).identity).toMatchObject({
      address: 'Teststrasse 1, 10115 Berlin',
      hours: [{ label: 'Mon-Fri', value: '9-18' }, { label: 'Sunday', value: 'Closed' }],
    })
  })

  it('serves the tagline in the shopper language', async () => {
    contentLocaleForRequest.mockResolvedValue('hi')
    localizeStorefrontContent.mockImplementation(async (content: Record<string, unknown>) => ({ ...content, metaTagline: 'टैग' }))
    const body = await (await GET()).json()
    expect(localizeStorefrontContent).toHaveBeenCalledWith(controls().storefront, 'hi')
    expect(body.storefront.metaTagline).toBe('टैग')
    expect(body.storefront.featuredLimit).toBe(8)
  })

  it('falls back when the AI gate or tenant lookup fails', async () => {
    storefrontAiAllowed.mockRejectedValue(new Error('x'))
    resolveTenant.mockRejectedValue(new Error('y'))
    const body = await (await GET()).json()
    expect(body.flags.aiStorefrontEnabled).toBe(false)
    expect(body.slug).toBeNull()
  })

  it('returns the store region, so the app formats money and dates like the store', async () => {
    const body = await (await GET()).json()
    expect(getStoreRegion).toHaveBeenCalled()
    expect(body.region).toEqual(US)
  })

  it('tells the app whether the store’s prices come without delivery', async () => {
    expect((await (await GET()).json()).deliveryExtra).toBe(false)
    expect(deliveryIsExtra).toHaveBeenCalledWith(US)
    deliveryIsExtra.mockResolvedValueOnce(true)
    expect((await (await GET()).json()).deliveryExtra).toBe(true)
  })

  it('surfaces a controls failure', async () => {
    getSiteControls.mockRejectedValue(new Error('db'))
    await expect(GET()).rejects.toThrow('db')
  })
})
