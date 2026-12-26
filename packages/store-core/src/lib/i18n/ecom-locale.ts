// Language prefixes on the ecom host: /hi/pricing is served by /pricing with x-jeffi-locale set. Only the public
// marketing pages carry one; /onboard, /dashboard, /claim, /pay, /legal and /api never do.
import { NextRequest } from 'next/server'
import { DEFAULT_LOCALE, LOCALE_COOKIE, isOffered, localizeHref as prefixHref, matchLocale, offeredLocales, splitLocalePrefix, type Locale } from '@jeffi/i18n'
import { isEcomLocalizable } from './ecom-paths'
import type { StorefrontLocale } from './middleware-locale'

/** Null off the ecom host. */
export function ecomLocale(request: NextRequest, hostname: string): StorefrontLocale | null {
  if (!hostname.startsWith('ecom.')) return null
  const { pathname, search, searchParams } = request.nextUrl
  const split = splitLocalePrefix(pathname)
  // A beta language is a store's to offer; this site has none of its texts.
  const prefix = split.locale && isOffered(split.locale) && isEcomLocalizable(split.pathname) ? split.locale : null
  const path = prefix ? split.pathname : pathname
  const navigation = request.method === 'GET' || request.method === 'HEAD'
  const plain: StorefrontLocale = { request, locale: null, path, finish: response => response }
  if (!isEcomLocalizable(path)) return plain

  if (prefix) {
    // English has no prefix.
    if (prefix === DEFAULT_LOCALE) return navigation ? { ...plain, redirectTo: path + search } : plain
    const target = new URL(request.url)
    target.pathname = path
    const inner = new NextRequest(target, { method: request.method, headers: request.headers })
    return { request: inner, locale: prefix, path, finish: response => response }
  }

  // Their own choice (never Accept-Language) sends an unprefixed page to its prefixed address.
  const cookie = matchLocale(request.cookies.get(LOCALE_COOKIE)?.value, offeredLocales())
  if (cookie && cookie !== DEFAULT_LOCALE && navigation && !searchParams.has('preview')) {
    return { ...plain, redirectTo: prefixHref(path, cookie, DEFAULT_LOCALE) + search }
  }
  // No prefix is English, whatever Accept-Language says.
  return { ...plain, locale: DEFAULT_LOCALE as Locale }
}
