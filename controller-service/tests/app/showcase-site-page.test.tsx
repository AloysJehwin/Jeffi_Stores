import { beforeEach, describe, it, expect, vi } from 'vitest'

// The Showcase site page: what it hands its client, a draft's languages too, each with the price of the workspace that pays.

const SITE = '11111111-1111-4111-8111-111111111111'
const languages = { priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false }
const site = { amount: 3, currency: 'USD', text: '$3' }
const more = { amount: 1.5, currency: 'USD', text: '$1.50' }
const h = vi.hoisted(() => ({ asked: [] as unknown[][], state: {} as Record<string, unknown>, tenantId: 't1' as string | null }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found') } }))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k, getLocale: async () => 'de' }))
vi.mock('@controller/app/(ecom)/ecom/_ui/page-prices', () => ({
  pagePrices: async (...where: unknown[]) => {
    h.asked.push(where)
    return { showcase_site: site, showcase_multilingual: more }
  },
}))
vi.mock('@controller/lib/ecom/owner-context', () => ({ loadOwnerContext: async () => ({ owner: { id: 'o1' }, tenant: { id: 't1', slug: 'acme', service_types: ['showcase'] } }) }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase: async () => ({ id: SITE, tenantId: h.tenantId, status: 'draft' }), listShowcaseLeads: async () => ({ total: 0 }) }))
vi.mock('@controller/lib/showcase/state', () => ({ showcaseConsoleState: async (s: any) => ({ id: s.id, status: s.status, ...h.state }), storePlanPrices: async () => null }))
vi.mock('@controller/lib/showcase/hosting', () => ({ needsKeepOnline: () => false }))
vi.mock('@controller/lib/ecom/multilingual-state', () => ({ multilingualState: async () => languages }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ openRevision: async () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/ShowcaseClient', () => ({ default: () => null }))

import ShowcaseSitePage from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/page'

const open = async (): Promise<any> => ShowcaseSitePage({ params: Promise.resolve({ siteId: SITE }), searchParams: Promise.resolve({}) })

beforeEach(() => {
  h.asked = []
  h.state = {}
  h.tenantId = 't1'
})

describe('Showcase site page', () => {
  it("loads a draft's languages too, so nothing is missing once it is live", async () => {
    const el = await open()
    expect(el.props.initial).toEqual({ id: SITE, status: 'draft', price: site })
    expect(el.props.multilingual).toEqual({ ...languages, price: more })
  })

  it('reads the prices once, of the workspace that pays for the site, else of the one that is open', async () => {
    h.tenantId = 't-other'
    await open()
    h.tenantId = null
    await open()
    expect(h.asked).toEqual([[{ tenantId: 't-other' }, 'de'], [{ tenantId: 't1' }, 'de']])
  })

  it('keeps the price the site’s own state brings', async () => {
    const own = { amount: 200, currency: 'INR', text: '₹200' }
    h.state = { price: own }
    expect((await open()).props.initial.price).toEqual(own)
  })
})
