import { describe, it, expect, vi } from 'vitest'

// The flagship's sitemap lists its policies, India's seller agreement too, but not the international one.

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []) }))
vi.mock('@/lib/legals/store-policies', () => ({
  getStorePolicies: vi.fn(async () => [
    { slug: 'merchant-agreement', unlisted: true },
    { slug: 'privacy-policy' },
    { slug: 'merchant-agreement-international', unlisted: true },
  ]),
}))
vi.mock('@/lib/i18n/alternates', async importOriginal => ({ ...(await importOriginal<object>()), localizeSitemap: (entries: unknown) => entries }))
vi.mock('@/lib/i18n/store-locales', () => ({ getStoreLocales: vi.fn(async () => ({ defaultLocale: 'en', enabled: ['en'] })) }))
vi.mock('@/lib/i18n/content/entities/catalog-slugs', () => ({
  allLocalizedSlugs: vi.fn(async () => new Map()),
  slugPath: (prefix: string, slug: string) => `${prefix}/${slug}`,
  slugPaths: () => ({}),
}))
vi.mock('@/lib/i18n/content/translated-locales', () => ({ translatedLocales: vi.fn(async () => new Map()) }))
vi.mock('@/lib/site/data/taxonomy', () => ({ categoryCounts: vi.fn(async () => new Map()) }))
vi.mock('@/app-shell/site-origin', () => ({ siteOrigin: vi.fn(async () => 'https://jeffistores.test') }))

import sitemap from '@/app-shell/sitemap'

describe('sitemap policies', () => {
  it('leaves out the international seller agreement and keeps the rest', async () => {
    const urls = ((await sitemap()) as { url: string }[]).map(e => e.url)
    expect(urls).toContain('https://jeffistores.test/legal/privacy-policy')
    expect(urls).toContain('https://jeffistores.test/legal/merchant-agreement')
    expect(urls).not.toContain('https://jeffistores.test/legal/merchant-agreement-international')
  })
})
