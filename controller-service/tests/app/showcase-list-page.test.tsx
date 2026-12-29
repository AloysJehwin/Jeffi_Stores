import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// /dashboard/showcase: every site at the price of the workspace that pays for it, each workspace's prices read once.

const h = vi.hoisted(() => ({
  sites: [] as { id: string; tenantId: string | null }[],
  asked: [] as unknown[][],
  listed: [] as { id: string; price: { text: string } }[],
  points: [] as string[],
}))
vi.mock('@controller/lib/ecom/owner-context', () => ({ loadOwnerContext: async () => ({ owner: { id: 'o-1' }, tenant: { id: 't-1', slug: 'acme' } }) }))
vi.mock('@controller/lib/showcase/state', () => ({
  consoleShowcases: async () => h.sites,
  showcaseConsoleState: async (s: { id: string }) => ({ id: s.id, priceInr: 200, monthlyInr: 200 }),
}))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ openRevisions: async () => ({}) }))
vi.mock('@controller/app/(ecom)/ecom/_ui/page-prices', () => ({
  pagePrices: async (where: { tenantId: string }, locale: string) => {
    h.asked.push([where, locale])
    return { showcase_site: { amount: 3, currency: 'USD', text: `$3 of ${where.tenantId}` } }
  },
}))
vi.mock('@controller/app/(ecom)/ecom/dashboard/_components/PageHeader', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/showcase/SitesList', () => ({
  default: (p: { sites: typeof h.listed }) => {
    h.listed = p.sites
    return null
  },
}))
vi.mock('@controller/app/(ecom)/ecom/dashboard/showcase/Studio', () => ({
  EmptyStudio: (p: { points: string[] }) => {
    h.points = p.points
    return null
  },
  StudioTips: () => null,
}))

import Page from '@controller/app/(ecom)/ecom/dashboard/showcase/page'

const open = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }))

beforeEach(() => {
  h.sites = []
  h.asked = []
  h.listed = []
  h.points = []
})

describe('the list of an owner’s Showcase sites', () => {
  it('shows each site at its own workspace’s price', async () => {
    h.sites = [{ id: 'a', tenantId: 't-1' }, { id: 'b', tenantId: 't-2' }, { id: 'c', tenantId: null }]
    await open()
    expect(h.listed.map(s => [s.id, s.price.text])).toEqual([['a', '$3 of t-1'], ['b', '$3 of t-2'], ['c', '$3 of t-1']])
    expect(h.asked).toEqual([[{ tenantId: 't-1' }, 'en'], [{ tenantId: 't-2' }, 'en']])
  })

  it('names the open workspace’s price while there is no site', async () => {
    await open()
    expect(h.points).toContain('7 days free, then $3 of t-1/month on your subscription, counted from when you publish')
    expect(h.asked).toEqual([[{ tenantId: 't-1' }, 'en']])
  })
})
