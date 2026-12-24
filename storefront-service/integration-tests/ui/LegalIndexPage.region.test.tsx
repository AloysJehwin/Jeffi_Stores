import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// Subscriptions run on Razorpay mandates, so only a store in India explains them beside its policies.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => store.region }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: async () => ({ name: 'Brezel Haus' }) }))
vi.mock('@/lib/legals/store-policies', () => ({ getStoreLegalContext: async () => ({ slug: 'brezel' }), policyPdfName: () => 'policy.pdf' }))
vi.mock('@/lib/i18n/content/site-content', () => ({
  shopperPolicies: async () => [{ slug: 'privacy-policy', title: 'Privacy Policy', description: 'What we collect.', lastUpdated: '1 Dec 2026' }],
}))
vi.mock('@/components/visitor/site/code/parts/utility/site-page', () => ({ renderUtilityPage: async () => null }))

import LegalIndexPage from '@storefront/app/(marketing)/legal/page'

const abroad = (country: string) => ({ country, isIndia: false, ...defaultsForCountry(country) })

describe('legal overview by store country', () => {
  it.each([
    ['India', INDIA_REGION, 1],
    ['Germany', abroad('DE'), 0],
    ['the US', abroad('US'), 0],
  ])('a store in %s lists its policies, with the auto-debit terms in India only', async (_name, region, terms) => {
    store.region = region
    render(await LegalIndexPage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText('Privacy Policy')).toBeInTheDocument()
    expect(screen.queryAllByText('Subscriptions & auto-debit')).toHaveLength(terms)
  })
})
