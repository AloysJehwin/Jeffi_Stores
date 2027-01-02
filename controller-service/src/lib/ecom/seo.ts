// Search-engine pages of ecom.jeffistores.in: canonical and hreflang, Open Graph, robots, sitemap and JSON-LD.
import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { DEFAULT_LOCALE, asLocale, offeredLocales, type Locale } from '@jeffi/i18n'
import { siteOrigin } from '@/app-shell/site-origin'
import { ecomHref } from '@/lib/i18n/ecom-paths'
import { APP_GROUPS } from '@controller/app/(ecom)/ecom/apps'
import { TOOLS } from '@controller/app/(ecom)/ecom/tools/registry'
import { SELL_PATHS } from '@controller/app/(ecom)/ecom/sell/pages'

export const SITE_NAME = 'Jeffi Commerce'

/** The X account cards credit (twitter:site). */
export const X_HANDLE = '@JeffiCommerce'

/** Public by design: proves to Search Console (ecommerce@) that the site is ours. Removing it ends the verification. */
export const GOOGLE_VERIFICATION = 'LEoN8Hc4qInz1q6dsB0SZmfChlqiZQ4BKTU1bOeoztA'

/** Public by design: IndexNow (Bing, Yandex, Naver) reads it at /indexnow.txt before it accepts our addresses. */
export const INDEXNOW_KEY = 'cf39ea64220769d1f456cf4ce544f017'

/** The languages search engines are offered: the live ones. A beta or hidden language's pages get noindex and point
 *  at the English page (ecomMetadata). */
export const INDEXED_LOCALES: readonly Locale[] = offeredLocales()

/** Jeffi Commerce's own profiles, for the Organization's sameAs and the footer. Empty entries render nothing. */
export const SOCIAL_PROFILES: { key: string; label: string; url: string }[] = [
  { key: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/jefficommerce/' },
  { key: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/profile.php?id=61597452366045' },
  { key: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/@JeffiCommerce' },
  { key: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/company/jefficommerce' },
  { key: 'x', label: 'X', url: 'https://x.com/JeffiCommerce' },
  { key: 'pinterest', label: 'Pinterest', url: 'https://www.pinterest.com/jefficommerce/' },
]
export const socialProfiles = () => SOCIAL_PROFILES.filter(p => p.url.startsWith('https://'))

/** The public pages (no language prefix): home, pricing, help, the apps index and every app, selling on marketplaces, the tools hub and every tool. */
export function publicPaths(): string[] {
  return ['/', '/pricing', '/help', '/partners', '/accessibility', '/apps', ...APP_GROUPS.flatMap(g => g.apps.map(a => `/apps/${a.slug}`)), ...SELL_PATHS, '/tools', ...TOOLS.map(t => `/tools/${t.slug}`)]
}

/** The pages offered in the sitemap: the public ones that answer a search (not the accessibility statement). */
export const sitemapPaths = () => publicPaths().filter(p => p !== '/accessibility')

export const ecomOrigin = siteOrigin

export const LOGO_FILE = 'logo.png'

/** The share card's file name: "/tools/gst-calculator" is tools.gst-calculator.png, the home page is home.png. */
export const cardFile = (path: string) => `${path === '/' ? 'home' : path.slice(1).replace(/\//g, '.')}.png`
export const pathOfCard = (file: string) => publicPaths().find(p => cardFile(p) === file)

const url = (origin: string, path: string, locale: Locale) => origin + ecomHref(path, locale)

/** Every indexed language of a page plus x-default (English), as hreflang values. */
export function languageUrls(origin: string, path: string): Record<string, string> {
  return {
    ...Object.fromEntries(INDEXED_LOCALES.map(l => [l, url(origin, path, l)])),
    'x-default': url(origin, path, DEFAULT_LOCALE),
  }
}

/** Metadata for a public ecom page. `path` carries no language prefix. */
export async function ecomMetadata({ path, title, description, noindex = false }: { path: string; title?: string; description?: string; noindex?: boolean }): Promise<Metadata> {
  const [origin, current, t] = await Promise.all([siteOrigin(), getLocale(), getTranslations('controller.ecom')])
  const locale = asLocale(current)
  const indexed = INDEXED_LOCALES.includes(locale)
  // A language that is not indexed points search engines at the English page.
  const canonical = url(origin, path, indexed ? locale : DEFAULT_LOCALE)
  const text = description ?? t('meta.description')
  const images = [{ url: `${origin}/share/${cardFile(publicPaths().includes(path) ? path : '/')}`, width: 1200, height: 630, alt: title ?? SITE_NAME }]
  return {
    ...(title ? { title } : {}),
    description: text,
    alternates: { canonical, languages: languageUrls(origin, path) },
    openGraph: { type: 'website', siteName: SITE_NAME, title: title ?? SITE_NAME, description: text, url: canonical, locale: `${locale}_IN`, images },
    twitter: { card: 'summary_large_image', site: X_HANDLE, title: title ?? SITE_NAME, description: text, images },
    ...(path === '/' ? { verification: { google: GOOGLE_VERIFICATION } } : {}),
    // Large previews let Discover and image results show the share card.
    robots: noindex || !indexed ? { index: false, follow: true } : { index: true, follow: true, 'max-image-preview': 'large' },
  }
}

export function organizationLd(origin: string) {
  const sameAs = socialProfiles().map(p => p.url)
  return { '@context': 'https://schema.org', '@type': 'Organization', name: SITE_NAME, url: origin, logo: `${origin}/share/${LOGO_FILE}`, ...(sameAs.length ? { sameAs } : {}) }
}

export function websiteLd(origin: string, locale: Locale) {
  return { '@context': 'https://schema.org', '@type': 'WebSite', name: SITE_NAME, url: origin, inLanguage: locale }
}

/** One Offer per plan whose price is known: its lowest monthly price as the pricing page shows it (the price book's). */
export function softwareLd({ origin, locale, description, plans, currency, taxIncluded }: {
  origin: string
  locale: Locale
  description: string
  plans: { name: string; monthly: number | null | undefined }[]
  currency: string
  taxIncluded: boolean
}) {
  const offers = plans
    .filter((p): p is { name: string; monthly: number } => typeof p.monthly === 'number' && p.monthly > 0)
    .map(p => ({
      '@type': 'Offer',
      name: p.name,
      url: url(origin, '/pricing', locale),
      price: String(p.monthly),
      priceCurrency: currency,
      priceSpecification: { '@type': 'UnitPriceSpecification', price: String(p.monthly), priceCurrency: currency, unitCode: 'MON', valueAddedTaxIncluded: taxIncluded },
    }))
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: SITE_NAME,
    url: origin,
    description,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: locale,
    ...(offers.length ? { offers } : {}),
  }
}

/** A free browser tool: WebApplication with a zero-price Offer. */
export function toolLd({ origin, locale, path, name, description }: { origin: string; locale: Locale; path: string; name: string; description: string }) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name,
    description,
    url: url(origin, path, locale),
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: locale,
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
    provider: { '@type': 'Organization', name: SITE_NAME, url: origin },
  }
}

export function faqLd(items: { q: string; a: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(i => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })),
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** sitemap.xml: each public page once per indexed language, every entry listing the others. */
export function sitemapXml(origin: string): string {
  const entries = sitemapPaths().flatMap(path => {
    const alternates = Object.entries(languageUrls(origin, path)).map(([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${esc(href)}"/>`).join('')
    return INDEXED_LOCALES.map(l => `<url><loc>${esc(url(origin, path, l))}</loc>${alternates}</url>`)
  })
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`
}

/** robots.txt: the public pages are open; the account and checkout paths, in every language, are not. */
export function robotsTxt(origin: string): string {
  // Sign-in and sign-up stay crawlable so their noindex tag is seen.
  const closed = ['/api/', '/onboard', '/dashboard', '/claim', '/pay']
  return ['User-agent: *', 'Allow: /', ...closed.map(p => `Disallow: ${p}`), '', `Sitemap: ${origin}/sitemap.xml`, ''].join('\n')
}
