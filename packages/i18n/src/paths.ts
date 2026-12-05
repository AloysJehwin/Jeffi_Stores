// Storefront URLs: the store's default language has no prefix, the others do (/ta/products).
import { isLocale, type Locale } from './config'

// Never prefixed: APIs, assets and the surfaces that take no URL locale.
const UNLOCALIZED = new Set([
  'api', 'admin', 'business', 'forms', 'staff', 'vault', 'auth', 'images', 'screenshots', '_next', '.well-known',
])

export function splitLocalePrefix(pathname: string): { locale: Locale | null; pathname: string } {
  const match = /^\/([a-z]{2,3})(?=\/|$)/.exec(pathname)
  if (!match || !isLocale(match[1])) return { locale: null, pathname }
  return { locale: match[1], pathname: pathname.slice(match[0].length) || '/' }
}

/** Whether a page at this path (without a prefix) exists once per language. */
export function isLocalizablePath(pathname: string): boolean {
  const first = pathname.split('/')[1] ?? ''
  if (UNLOCALIZED.has(first) || first.startsWith('_')) return false
  // Files such as /sitemap.xml and /icon.png.
  return !/\.[a-z0-9]{2,11}$/i.test(pathname)
}

/** A same-site href as it reads in `locale`. External, relative and unlocalized hrefs are returned unchanged. */
export function localizeHref(href: string, locale: string, defaultLocale: string): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href
  const cut = href.search(/[?#]/)
  const path = cut === -1 ? href : href.slice(0, cut)
  const rest = cut === -1 ? '' : href.slice(cut)
  const bare = splitLocalePrefix(path).pathname
  if (!isLocalizablePath(bare)) return href
  if (locale === defaultLocale || !isLocale(locale)) return bare + rest
  return `/${locale}${bare === '/' ? '' : bare}${rest}`
}
