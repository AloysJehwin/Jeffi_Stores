import { describe, it, expect, vi, beforeEach } from 'vitest'

const getSiteControls = vi.hoisted(() => vi.fn())
const GERMANY = vi.hoisted(() => ({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }))
const getStoreRegion = vi.hoisted(() => vi.fn(async (): Promise<any> => GERMANY))

vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls }))
vi.mock('@/lib/shared/storefront-ai', () => ({ storefrontAiAllowed: vi.fn(async () => false) }))
vi.mock('@/lib/tenancy/tenant-context', async importOriginal => ({ ...(await importOriginal<any>()), resolveTenant: vi.fn(async () => ({ slug: 'berlin' })) }))
vi.mock('@/lib/i18n/content/overlay', () => ({ contentLocaleForRequest: vi.fn(async () => null) }))
vi.mock('@/lib/i18n/content/site-content', () => ({ localizeStorefrontContent: vi.fn(async (c: unknown) => c) }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion }))

import { GET } from '@storefront/app/api/(public)/store-config/route'

const paypal = { id: 'm1', type: 'paypal', name: 'PayPal', payee: {}, link: 'https://paypal.me/shop', qrUrl: '', instructions: '', requireReference: false, requireScreenshot: false, enabled: true }
const controls = (hidden?: string[]) => ({
  identity: { name: 'Berlin' },
  flags: { digitalProductsEnabled: true, manualPaymentsEnabled: true },
  values: {},
  storefront: {},
  manualMethods: [paypal],
  ...(hidden ? { hiddenManualTypes: hidden } : {}),
})

describe('GET /api/store-config with the store\'s own PayPal connected', () => {
  beforeEach(() => {
    getStoreRegion.mockResolvedValue(GERMANY)
  })

  it('gives the app no manual PayPal while the automatic one stands in for it, and no digital products abroad', async () => {
    getSiteControls.mockResolvedValue(controls(['paypal']))
    const body = await (await GET()).json()
    expect(body.manualMethods).toEqual([])
    expect(body.flags.digitalProductsEnabled).toBe(false)
    getSiteControls.mockResolvedValue(controls())
    expect((await (await GET()).json()).manualMethods.map((m: { id: string }) => m.id)).toEqual(['m1'])
  })

  it('leaves an Indian store\'s digital products as they are', async () => {
    getStoreRegion.mockResolvedValue({ country: 'IN', currency: 'INR', isIndia: true })
    getSiteControls.mockResolvedValue(controls())
    expect((await (await GET()).json()).flags.digitalProductsEnabled).toBe(true)
  })
})
