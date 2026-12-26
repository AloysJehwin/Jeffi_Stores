// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// What a search result and the installed app say about a store that has written no description of its own.

const m = vi.hoisted(() => ({ content: {} as { metaTagline?: string; metaDescription?: string }, reader: null as string | null }))
vi.mock('@/lib/catalog/site-controls', () => ({
  getStoreIdentity: vi.fn(async () => ({ name: 'Halo Audio', logoUrl: '', faviconUrl: '' })),
  getStorefrontContent: vi.fn(async () => m.content),
  getSiteControls: vi.fn(),
}))
vi.mock('@/lib/i18n/content/site-content', () => ({ shopperStorefrontContent: vi.fn(async () => m.content), localizeStorefrontContent: vi.fn() }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('next-intl/server', async () => {
  const { server } = await import('../helpers/next-intl')
  // A reader in another language: the texts are marked with it, so a fixed English one shows.
  const getTranslations = async (ns: string) => {
    const t = await server.getTranslations(ns)
    return (key: string, values?: Record<string, string>) => (m.reader ? `[${m.reader}] ${t(key, values)}` : t(key, values))
  }
  return { ...server, getTranslations }
})
// The page around the metadata isn't drawn here.
vi.mock('@/app-shell/script-fonts', () => ({ scriptFontCss: () => null }))
vi.mock('@/components/ConditionalLayout', () => ({ default: () => null }))
vi.mock('@/components/visitor/site/code/parts/chrome/code-chrome', () => ({ loadCodeChrome: vi.fn() }))
vi.mock('@/lib/site/chrome', () => ({ getSiteChrome: vi.fn() }))
vi.mock('@/lib/site/store', () => ({ getPublishedTheme: vi.fn(), getSiteDraft: vi.fn() }))

import manifest from '@/app-shell/manifest'
import { generateMetadata } from '@/app-shell/RootLayout'

const descriptions = async () => [(await generateMetadata()).description, (await manifest()).description]

describe('the description of a store without one', () => {
  beforeEach(() => {
    m.content = {}
    m.reader = null
  })

  it('names the store', async () => {
    expect(await descriptions()).toEqual(['Shop online at Halo Audio.', 'Shop online at Halo Audio.'])
  })

  it("is written in the reader's language", async () => {
    m.reader = 'de'
    expect(await descriptions()).toEqual(['[de] Shop online at Halo Audio.', '[de] Shop online at Halo Audio.'])
  })

  it("leaves the store's own words as they are", async () => {
    m.reader = 'de'
    m.content = { metaDescription: 'Speakers made in Pune.' }
    expect(await descriptions()).toEqual(['Speakers made in Pune.', 'Speakers made in Pune.'])
  })
})
