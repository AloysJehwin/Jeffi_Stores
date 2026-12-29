import { beforeEach, describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

const owner = vi.hoisted(() => ({
  tenants: [] as Record<string, unknown>[],
  country: 'IN',
  sub: null as Record<string, unknown> | null,
  pay: 'ask',
  backs: [] as Record<string, unknown>[],
  draft: null as Record<string, unknown> | null,
  entry: null as Record<string, unknown> | null,
  release: vi.fn(async () => {}),
}))

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }), headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: async () => ({ id: 'o-1', email: 'owner@example.com', name: 'Greta' }) }))
vi.mock('@/lib/tenant-registry', () => ({
  getOwnerTenants: async () => owner.tenants,
  hasService: () => true,
  listPlans: async () => [],
  getDraft: async () => owner.draft,
  reopenDraft: vi.fn(),
  restartDraft: vi.fn(),
  getOwnerBankAccount: async () => null,
  controlPlanePool: () => ({ query: async () => ({ rows: [] }) }),
}))
vi.mock('@/lib/tenant-registry/provisioning', () => ({ loadSetupOutcome: async () => null }))
vi.mock('@controller/lib/region/tenant-region', () => ({
  readTenantRegion: async () => (owner.country === 'IN' ? INDIA_REGION : { country: owner.country, isIndia: false, ...defaultsForCountry(owner.country) }),
}))
vi.mock('@controller/lib/region/intl-billing', () => ({ platformPay: async () => owner.pay }))
vi.mock('@controller/lib/provisioning/start-store', () => ({ startStoreIfReady: async () => false }))
vi.mock('@controller/lib/compute/catalog', () => ({ computeSpecEnabled: () => false }))
vi.mock('@controller/lib/site-studio/setup', () => ({ installedBySetup: async () => false, savedDesign: async () => null }))
vi.mock('@controller/lib/site-studio/sessions', () => ({ releaseStoreStudio: owner.release }))
vi.mock('@controller/lib/kyb/store', () => ({ getKybRecord: async () => null, listKybDocuments: async () => [] }))
vi.mock('@controller/lib/billing/subscription', () => ({ currentSubscription: async () => owner.sub }))
vi.mock('@controller/lib/billing/coupon-preview', () => ({ checkoutAddonBacks: async () => owner.backs }))
vi.mock('@/lib/catalog/site-controls', () => ({ getFeatureFlags: async () => ({}) }))
vi.mock('@/lib/billing/requested-addons', () => ({ addonPrices: async () => [], getRequestedAddons: async () => [] }))
vi.mock('@/lib/integrations/central', () => ({ centralRazorpay: async () => null }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: async () => ({ rate: 88 }) }))
vi.mock('@controller/app/(ecom)/ecom/_ui/page-prices', () => ({
  visitorPrices: async (country: string | undefined, locale: string) => ({ showcase_site: { text: country ? `${country}'s month in ${locale}` : '₹200' } }),
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/OnboardEntry', () => ({
  default: (p: Record<string, unknown>) => {
    owner.entry = p
    return null
  },
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/OnboardWizard', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/onboard/PaymentTrigger', () => ({
  default: (p: { firstPayment?: Record<string, unknown> | null; addonBacks?: { code: string }[] }) =>
    `first payment ${p.firstPayment ? Object.values(p.firstPayment).join('|') : 'none'}; back ${p.addonBacks?.map(b => b.code).join(',') || 'none'}`,
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/OnboardShell', () => ({ default: ({ children }: { children: React.ReactNode }) => children }))
vi.mock('@controller/app/(ecom)/ecom/onboard/_studio/ReviewSitePreview', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/SetupProgress', async () => {
  const { useStoreZone } = await import('@controller/components/ecom/StoreRegion')
  return { default: () => `closes on ${useStoreZone()} time` }
})
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/StoreClosed', () => ({ default: () => null, outcomeHeading: () => ({}) }))

import Page from '@controller/app/(ecom)/ecom/onboard/page'

const open = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }))
const store = (status: string) => ({ id: 't-1', slug: 'werkbank', display_name: 'Werkbank', status, billing_interval: 'monthly', plan: 'basic' })

beforeEach(() => {
  owner.country = 'IN'
  owner.sub = null
  owner.pay = 'ask'
  owner.backs = []
  owner.draft = null
  owner.entry = null
})

describe('ecom/onboard with an application', () => {
  it('is under review until staff decide', async () => {
    owner.tenants = [store('pending_approval')]
    expect(await open()).toContain('Under review')
  })

  it.each([
    ['IN', INDIA_REGION.timeZone],
    ['DE', 'Europe/Berlin'],
  ])("shows the build of a store in %s on the store's clock", async (country, zone) => {
    owner.country = country
    owner.tenants = [store('provisioning')]
    expect(await open()).toContain(`closes on ${zone} time`)
  })

  it.each(['active', 'suspended'])('goes to the overview once the store is %s', async status => {
    owner.tenants = [store(status)]
    await expect(open()).rejects.toThrow('redirect /dashboard')
  })

  it.each(['IN', 'DE'])('leads a rejected owner (%s) to what was not accepted', async country => {
    owner.country = country
    owner.tenants = [store('rejected')]
    const html = await open()
    expect(html).toContain('href="/dashboard/business"')
    expect(html).toContain('Business verification')
  })
})

describe('ecom/onboard waiting for its first payment', () => {
  const waiting = { ...store('awaiting_payment'), razorpay_subscription_id: 'sub_1', razorpay_checkout_url: null, monthly_price_inr: 2235 }

  it('hands a plan coupon’s first payment and what follows it to the payment step', async () => {
    owner.tenants = [waiting]
    owner.pay = 'india'
    owner.sub = { amountPaise: 223500, interval: 'monthly', startAt: '2027-04-01T06:00:00.000Z', coupon: { codes: ['HALF3'], first: { code: 'HALF3', months: 3, paise: 335300 } } }
    owner.backs = [{ id: 'ad_free', code: 'ADS', months: 2, backPaise: 50000, yearly: false }]
    expect(await open()).toContain('first payment HALF3|3|335300|223500|false|2027-04-01T06:00:00.000Z; back ADS')
  })

  it('without a coupon hands none', async () => {
    owner.tenants = [waiting]
    owner.pay = 'india'
    owner.sub = { amountPaise: 223500, interval: 'monthly', startAt: null, coupon: null }
    expect(await open()).toContain('first payment none; back none')
  })
})

describe('ecom/onboard for a new store', () => {
  const start = async (q: Record<string, string>) => {
    owner.tenants = []
    renderToStaticMarkup(await Page({ searchParams: Promise.resolve(q) }))
    return owner.entry?.initialDraft
  }

  it('opens the store step on the shop name typed on the first page', async () => {
    expect(await start({ name: '  Asha   Handlooms ' })).toEqual({ current_step: 0, data: { displayName: 'Asha Handlooms' } })
    expect(await start({})).toBeNull()
  })

  it('leaves a draft in progress as it was', async () => {
    owner.draft = { status: 'draft', current_step: 2, data: { displayName: 'Werkbank' } }
    expect(await start({ name: 'Asha' })).toEqual({ current_step: 2, data: { displayName: 'Werkbank' } })
  })

  it('gives the owner back the site a closed store wore, and opens even when that fails', async () => {
    await start({})
    expect(owner.release).toHaveBeenCalledWith('o-1')
    owner.release.mockRejectedValueOnce(new Error('db down'))
    expect(await start({ name: 'Asha' })).toMatchObject({ data: { displayName: 'Asha' } })
  })

  it('starts on the store when a store was chosen before (service=store), else on the choice', async () => {
    await start({ service: 'store' })
    expect(owner.entry?.startWithStore).toBe(true)
    await start({})
    expect(owner.entry?.startWithStore).toBe(false)
  })

  it('names the Showcase month the visitor pays: rupees, or the price in the country of the address', async () => {
    await start({})
    expect(owner.entry?.showcasePrice).toBe('₹200')
    await start({ country: 'DE' })
    expect(owner.entry?.showcasePrice).toBe("DE's month in en")
  })
})
