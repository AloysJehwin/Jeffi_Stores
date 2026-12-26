import { describe, it, expect, vi } from 'vitest'

// The international seller agreement stays out of search until a lawyer has read it; other policies are indexed.

vi.mock('@/lib/i18n/content/site-content', () => ({
  shopperPolicyBySlug: vi.fn(async (slug: string) => ({ slug, title: `Policy ${slug}`, description: 'About it', sections: [] })),
}))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: vi.fn(async () => ({ name: 'Jeffi Stores' })) }))
vi.mock('@/lib/i18n/alternates', () => ({ storeAlternates: vi.fn(async () => ({ canonical: '/legal' })) }))
vi.mock('@/lib/i18n/content/translated-locales', () => ({ translatedLocalesOf: vi.fn(async () => []) }))
vi.mock('@/lib/legals/store-policies', () => ({ getStoreLegalContext: vi.fn(), policyPdfName: vi.fn() }))
vi.mock('@/components/visitor/site/code/parts/utility/site-page', () => ({ renderUtilityPage: vi.fn() }))
vi.mock('@/components/visitor/account/AccountDeletionPanel', () => ({ default: () => null }))

import { generateMetadata } from '@storefront/app/(marketing)/legal/[slug]/page'

const meta = (slug: string) => generateMetadata({ params: Promise.resolve({ slug }) })

describe('policy page robots', () => {
  it('keeps the international seller agreement out of search', async () => {
    expect(await meta('merchant-agreement-international')).toMatchObject({ robots: { index: false, follow: false } })
  })

  it('leaves India’s agreement and the other policies indexable', async () => {
    for (const slug of ['merchant-agreement', 'privacy-policy', 'legal-notice']) {
      const m = await meta(slug)
      expect(m).toMatchObject({ title: `Policy ${slug} | Jeffi Stores` })
      expect(m).not.toHaveProperty('robots')
    }
  })
})
