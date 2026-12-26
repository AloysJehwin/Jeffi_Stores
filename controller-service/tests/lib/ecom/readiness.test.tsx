import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { LOCALE_INFO, offeredLocales, type Locale, type LocaleStatus } from '@jeffi/i18n'

// A beta or hidden language stays out of the ecom switcher, the sitemap and hreflang, and its pages are noindex.

const m = vi.hoisted(() => ({ locale: 'en' }))
vi.mock('@/app-shell/site-origin', () => ({ siteOrigin: async () => 'https://ecom.jeffistores.in' }))
vi.mock('next-intl/server', () => ({ getLocale: async () => m.locale, getTranslations: async () => (key: string) => key }))
vi.mock('next-intl', () => ({ useLocale: () => m.locale, useTranslations: () => (key: string) => key }))
vi.mock('next/navigation', () => ({ usePathname: () => '/pricing' }))

import EcomLanguage from '@controller/app/(ecom)/ecom/EcomLanguage'

const ORIGIN = 'https://ecom.jeffistores.in'

// The live languages as shipped; the beta ones are never on the ecom site.
const LIVE = offeredLocales()

function withStatus(code: Locale, status: LocaleStatus, check: () => void) {
  const info = LOCALE_INFO[code] as { status: LocaleStatus }
  const was = info.status
  info.status = status
  try {
    check()
  } finally {
    info.status = was
  }
}

// seo.ts reads the table once, as it loads: fresh copies of both, the table set first.
async function seoWith(code: Locale, status: LocaleStatus) {
  vi.resetModules()
  const i18n = await import('@jeffi/i18n')
  ;(i18n.LOCALE_INFO[code] as { status: LocaleStatus }).status = status
  return import('@controller/lib/ecom/seo')
}

afterEach(() => {
  cleanup()
  m.locale = 'en'
})

describe('ecom switcher and readiness', () => {
  it('links only the live languages', () => {
    for (const status of ['beta', 'hidden'] as const) {
      withStatus('ta', status, () => {
        const { container } = render(<EcomLanguage />)
        expect(container.querySelector('a[hreflang="ta"]')).toBeNull()
        expect(container.querySelector('a[hreflang="hi"]')?.getAttribute('href')).toBe('/hi/pricing')
        expect(container.querySelectorAll('a[hreflang]')).toHaveLength(LIVE.length - 1)
        cleanup()
      })
    }
  })
})

describe('ecom search pages and readiness', () => {
  it('index every language while all are live', async () => {
    expect((await seoWith('ta', 'live')).INDEXED_LOCALES).toEqual(LIVE)
  })

  it('leave a beta or hidden language out of the sitemap and hreflang', async () => {
    for (const status of ['beta', 'hidden'] as const) {
      const seo = await seoWith('ta', status)
      expect(seo.INDEXED_LOCALES).not.toContain('ta')
      expect(seo.languageUrls(ORIGIN, '/pricing')).not.toHaveProperty('ta')
      const xml = seo.sitemapXml(ORIGIN)
      expect(xml).not.toContain('hreflang="ta"')
      expect(xml.match(/<url>/g)).toHaveLength(seo.sitemapPaths().length * (LIVE.length - 1))
    }
  })

  it('keep a beta page out of search, pointing at the English one', async () => {
    m.locale = 'ta'
    const seo = await seoWith('ta', 'beta')
    const meta = await seo.ecomMetadata({ path: '/pricing' })
    expect(meta.robots).toEqual({ index: false, follow: true })
    expect(meta.alternates?.canonical).toBe(`${ORIGIN}/pricing`)
  })
})
