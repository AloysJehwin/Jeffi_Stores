import { describe, it, expect, vi } from 'vitest'

// The Showcase site page: what it hands its client, a draft's languages too.

const SITE = '11111111-1111-4111-8111-111111111111'
const languages = { priceInr: 99, lineStatus: null, endsAt: null, checkoutUrl: null, active: false, canAdd: false }
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found') } }))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }))
vi.mock('@controller/lib/ecom/owner-context', () => ({ loadOwnerContext: async () => ({ owner: { id: 'o1' }, tenant: { id: 't1', slug: 'acme', service_types: ['showcase'] } }) }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase: async () => ({ id: SITE, tenantId: 't1', status: 'draft' }), listShowcaseLeads: async () => ({ total: 0 }) }))
vi.mock('@controller/lib/showcase/state', () => ({ showcaseConsoleState: async (s: any) => ({ id: s.id, status: s.status }), storePlanPrices: async () => null }))
vi.mock('@controller/lib/showcase/hosting', () => ({ needsKeepOnline: () => false }))
vi.mock('@controller/lib/ecom/multilingual-state', () => ({ multilingualState: async () => languages }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ openRevision: async () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/ShowcaseClient', () => ({ default: () => null }))

import ShowcaseSitePage from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/page'

describe('Showcase site page', () => {
  it("loads a draft's languages too, so nothing is missing once it is live", async () => {
    const el: any = await ShowcaseSitePage({ params: Promise.resolve({ siteId: SITE }), searchParams: Promise.resolve({}) })
    expect(el.props.initial).toEqual({ id: SITE, status: 'draft' })
    expect(el.props.multilingual).toEqual(languages)
  })
})
