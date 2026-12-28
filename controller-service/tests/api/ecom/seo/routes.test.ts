// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

// robots.txt and sitemap.xml of the ecom host: public pages in every indexed language with hreflang, private paths closed.

vi.mock('@/app-shell/site-origin', () => ({ siteOrigin: async () => 'https://ecom.jeffistores.in' }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'hi', getTranslations: async () => (key: string) => key }))
const shareCard = vi.hoisted(() => vi.fn((c: { title: string; text?: string }) => Response.json(c)))
vi.mock('@controller/lib/ecom/share-card', () => ({ shareCard, brandMark: () => Buffer.from('png') }))

import { GET as robots } from '@controller/app/(ecom)/ecom/robots.txt/route'
import { GET as sitemap } from '@controller/app/(ecom)/ecom/sitemap.xml/route'
import { GET as share } from '@controller/app/(ecom)/ecom/share/[card]/route'
import { GET as indexNowKey } from '@controller/app/(ecom)/ecom/indexnow.txt/route'
import { GOOGLE_VERIFICATION, INDEXED_LOCALES, INDEXNOW_KEY, cardFile, ecomMetadata, organizationLd, publicPaths, sitemapPaths } from '@controller/lib/ecom/seo'

describe('ecom robots.txt', () => {
  it('opens the site, closes the account paths and names the sitemap', async () => {
    const res = await robots()
    expect(res.headers.get('content-type')).toContain('text/plain')
    const body = await res.text()
    expect(body).toContain('Allow: /\n')
    for (const p of ['/api/', '/onboard', '/dashboard', '/claim', '/pay']) expect(body).toContain(`Disallow: ${p}\n`)
    expect(body).not.toContain('Disallow: /signin')
    expect(body).toContain('Sitemap: https://ecom.jeffistores.in/sitemap.xml')
  })
})

describe('ecom sitemap.xml', () => {
  it('lists each public page once per indexed language with alternates and x-default', async () => {
    const res = await sitemap()
    expect(res.headers.get('content-type')).toContain('application/xml')
    const body = await res.text()
    expect(body.match(/<url>/g)).toHaveLength(sitemapPaths().length * INDEXED_LOCALES.length)
    expect(body).toContain('<loc>https://ecom.jeffistores.in/pricing</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/hi/pricing</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/tools/gst-calculator</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/ta/partners</loc>')
    // Help took what left the first page and the top bar: it stays findable in every language.
    expect(body).toContain('<loc>https://ecom.jeffistores.in/help</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/hi/help</loc>')
    // The accessibility statement stays public, out of the sitemap.
    expect(body).not.toContain('/accessibility')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/hi</loc>')
    expect(body).toContain('hreflang="x-default" href="https://ecom.jeffistores.in/pricing"')
    expect(body).toContain('hreflang="ta" href="https://ecom.jeffistores.in/ta/apps"')
    expect(body).not.toContain('/signin')
  })
})

describe('ecom share cards', () => {
  const card = (file: string) => share(new Request('https://ecom.jeffistores.in'), { params: Promise.resolve({ card: file }) })

  it('draws one for every public page, under its own file name', async () => {
    expect(new Set(publicPaths().map(cardFile)).size).toBe(publicPaths().length)
    for (const p of publicPaths()) expect((await card(cardFile(p))).status).toBe(200)
    // English words, whatever language the visitor reads.
    expect(shareCard).toHaveBeenCalledWith({ title: 'GST calculator', text: expect.stringMatching(/^Add or remove GST/) })
    expect(shareCard).toHaveBeenCalledWith({ title: 'Help', text: 'Questions, contact and films of the app' })
    expect((await card('tools.unknown.png')).status).toBe(404)
  })

  it('serves the logo the Organization markup names', async () => {
    const logo = organizationLd('https://ecom.jeffistores.in').logo
    expect((await card(logo.split('/').pop()!)).headers.get('content-type')).toBe('image/png')
  })

  it('gives every page its card, and only the home page the Google tag', async () => {
    const home = await ecomMetadata({ path: '/', title: 'Home' })
    expect(home.verification).toEqual({ google: GOOGLE_VERIFICATION })
    expect(home.openGraph?.images).toMatchObject([{ url: 'https://ecom.jeffistores.in/share/home.png' }])
    const tool = await ecomMetadata({ path: '/tools/gst-calculator', title: 'GST' })
    expect(tool.verification).toBeUndefined()
    expect(tool.twitter).toMatchObject({ card: 'summary_large_image', site: '@JeffiCommerce', images: [{ url: 'https://ecom.jeffistores.in/share/tools.gst-calculator.png' }] })
    expect(tool.robots).toEqual({ index: true, follow: true, 'max-image-preview': 'large' })
    expect((await ecomMetadata({ path: '/signin', noindex: true })).robots).toEqual({ index: false, follow: true })
    // A page outside the sitemap (sign-in) shares the home card.
    expect((await ecomMetadata({ path: '/signin', noindex: true })).openGraph?.images).toMatchObject([{ url: 'https://ecom.jeffistores.in/share/home.png' }])
  })
})

describe('ecom indexnow.txt', () => {
  it('is exactly the key', async () => {
    expect(await indexNowKey().text()).toBe(INDEXNOW_KEY)
  })
})
