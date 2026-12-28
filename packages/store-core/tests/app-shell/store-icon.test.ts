// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A store's tab icon: its favicon, else its logo, else its mark (two letters of its name in its theme's colours).

const m = vi.hoisted(() => ({ identity: { name: 'Halo Audio', logoUrl: '', faviconUrl: '' }, theme: null as unknown }))
vi.mock('@/lib/catalog/site-controls', () => ({ getStoreIdentity: vi.fn(async () => m.identity), getStorefrontContent: vi.fn(async () => ({})), getSiteControls: vi.fn() }))
vi.mock('@/lib/i18n/content/site-content', () => ({ shopperStorefrontContent: vi.fn(async () => ({})), localizeStorefrontContent: vi.fn() }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('next-intl/server', async () => (await import('../helpers/next-intl')).server)
vi.mock('@/app-shell/script-fonts', () => ({ scriptFontCss: () => null }))
vi.mock('@/components/ConditionalLayout', () => ({ default: () => null }))
vi.mock('@/components/visitor/site/code/parts/chrome/code-chrome', () => ({ loadCodeChrome: vi.fn() }))
vi.mock('@/lib/site/chrome', () => ({ getSiteChrome: vi.fn() }))
vi.mock('@/lib/site/store', () => ({ getPublishedTheme: vi.fn(async () => m.theme), getSiteDraft: vi.fn() }))

import { generateMetadata } from '@/app-shell/RootLayout'

const icons = async () => (await generateMetadata()).icons as { icon: unknown; apple: unknown }

describe("a store's tab icon", () => {
  beforeEach(() => {
    m.identity = { name: 'Halo Audio', logoUrl: '', faviconUrl: '' }
    m.theme = { primary: '#336699', accent: '#ff8800' }
  })

  it('is its mark in its theme colours without a favicon or logo', async () => {
    const { icon, apple } = await icons()
    const [mark] = icon as { url: string; type: string }[]
    expect(mark.type).toBe('image/svg+xml')
    const svg = decodeURIComponent(mark.url.replace('data:image/svg+xml,', ''))
    expect(svg).toContain('>Ha</text>')
    expect(svg).toContain('#336699')
    expect(apple).toBe('/apple-icon.png')
  })

  it('is its favicon, else its logo, when it has one', async () => {
    m.identity = { name: 'Halo Audio', logoUrl: 'https://cdn.x.in/logo.png', faviconUrl: '' }
    expect(await icons()).toEqual({ icon: 'https://cdn.x.in/logo.png', apple: 'https://cdn.x.in/logo.png' })
    m.identity = { name: 'Halo Audio', logoUrl: 'https://cdn.x.in/logo.png', faviconUrl: 'https://cdn.x.in/fav.png' }
    expect((await icons()).icon).toBe('https://cdn.x.in/fav.png')
  })

  it("is the platform's for a store without a name, and the mark still draws when the theme can't be read", async () => {
    m.identity = { name: '', logoUrl: '', faviconUrl: '' }
    expect((await icons()).icon).toEqual([{ url: '/favicon.ico', sizes: '32x32' }, { url: '/icon.png' }])
    m.identity = { name: 'Halo Audio', logoUrl: '', faviconUrl: '' }
    m.theme = Promise.reject(new Error('down'))
    expect(((await icons()).icon as { type: string }[])[0].type).toBe('image/svg+xml')
  })
})
