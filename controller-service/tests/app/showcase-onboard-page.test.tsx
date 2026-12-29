import { beforeEach, describe, expect, it, vi } from 'vitest'

// /onboard/showcase names the month of the workspace that will pay for the site; without one yet, the visitor's country's.

const h = vi.hoisted(() => ({ pays: null as string | null }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: 'sid' }) }), headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`)
  },
}))
vi.mock('@/lib/auth/owner-session', () => ({ OWNER_COOKIE: 'owner_sid', resolveOwnerSession: async () => ({ id: 'o-1', email: 'owner@example.com', name: 'Greta' }) }))
vi.mock('@/lib/showcase/host', () => ({ showcaseUrl: (slug: string) => `https://site-${slug}.example` }))
vi.mock('@/lib/showcase/store', () => ({ listShowcasesByOwner: async () => [] }))
vi.mock('@controller/lib/showcase/billing', () => ({ showcaseWalletTenant: async () => h.pays }))
vi.mock('@controller/lib/showcase-builder/site', () => ({
  ownedShowcase: async (_owner: string, id: string) => ({ id, slug: 'acme', status: 'draft', tenantId: null }),
  siteForClient: (site: unknown) => site,
}))
vi.mock('@controller/app/(ecom)/ecom/_ui/page-prices', () => ({
  pagePrices: async (where: { tenantId: string }, locale: string) => ({ showcase_site: { text: `the month of ${where.tenantId} in ${locale}` } }),
  visitorPrices: async (country: string | undefined, locale: string) => ({ showcase_site: { text: `the month of ${country ?? 'India'} in ${locale}` } }),
}))
vi.mock('@controller/app/(ecom)/ecom/onboard/showcase/ShowcaseOnboard', () => ({ default: () => null }))

import Page from '@controller/app/(ecom)/ecom/onboard/showcase/page'

const price = async (q: { site?: string; new?: string; country?: string }) => ((await Page({ searchParams: Promise.resolve(q) })) as any).props.price

beforeEach(() => {
  h.pays = null
})

describe('the Showcase sign-up page', () => {
  it('names the price of the workspace that pays, whatever country the address asks for', async () => {
    h.pays = 't-1'
    expect(await price({ site: 's1', country: 'US' })).toBe('the month of t-1 in en')
  })

  it("names the visitor's while no workspace pays yet", async () => {
    expect(await price({ site: 's1', country: 'US' })).toBe('the month of US in en')
    expect(await price({ new: '1' })).toBe('the month of India in en')
  })
})
