// Which ecom paths take a language prefix, and how an href reads in a language (also used by client components).
import { DEFAULT_LOCALE, localizeHref as prefixHref, splitLocalePrefix } from '@jeffi/i18n'

const LOCALIZABLE = /^\/(?:(?:apps(?:\/[^/]+)?|tools(?:\/[^/]+)?|pricing|help|partners|accessibility|signin|signup))?\/?$/

/** Whether this ecom path (no prefix) exists once per language. */
export function isEcomLocalizable(pathname: string): boolean {
  return LOCALIZABLE.test(pathname)
}

/** A same-site ecom href as it reads in `locale`; pages that take no prefix come back unchanged. */
export function ecomHref(href: string, locale: string): string {
  if (!href.startsWith('/') || href.startsWith('//')) return href
  const path = href.split(/[?#]/)[0]
  if (!isEcomLocalizable(splitLocalePrefix(path).pathname)) return href
  return prefixHref(href, locale, DEFAULT_LOCALE)
}
