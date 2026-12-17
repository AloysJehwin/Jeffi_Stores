// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'

// robots.txt and sitemap.xml of the ecom host: public pages in every indexed language with hreflang, private paths closed.

vi.mock('@/app-shell/site-origin', () => ({ siteOrigin: async () => 'https://ecom.jeffistores.in' }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en', getTranslations: async () => (key: string) => key }))

import { GET as robots } from '@controller/app/(ecom)/ecom/robots.txt/route'
import { GET as sitemap } from '@controller/app/(ecom)/ecom/sitemap.xml/route'
import { INDEXED_LOCALES, publicPaths } from '@controller/lib/ecom/seo'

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
    expect(body.match(/<url>/g)).toHaveLength(publicPaths().length * INDEXED_LOCALES.length)
    expect(body).toContain('<loc>https://ecom.jeffistores.in/pricing</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/hi/pricing</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/accessibility</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/ta/accessibility</loc>')
    expect(body).toContain('<loc>https://ecom.jeffistores.in/hi</loc>')
    expect(body).toContain('hreflang="x-default" href="https://ecom.jeffistores.in/pricing"')
    expect(body).toContain('hreflang="ta" href="https://ecom.jeffistores.in/ta/apps"')
    expect(body).not.toContain('/signin')
  })
})
