// Storefront language prefixes: /ta/products is served by the /products route with x-jeffi-locale set.
// A request with no prefix and no language cookie costs nothing here.
import { NextRequest, type NextResponse } from 'next/server'
import {
  LOCALE_COOKIE,
  isLocalizablePath,
  localizeHref,
  matchLocale,
  splitLocalePrefix,
  type Locale,
} from '@jeffi/i18n'
import { currentApp } from '@/lib/service-routing'
import { appFromHost, resolveTenantFromHost, slugFromHost } from '@/lib/tenant-registry'
import { isControllerHost } from '@/lib/tenancy/admin-host'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'
import { getStoreLocales, type StoreLocales } from './store-locales'

export type StorefrontLocale = {
  /** Send the visitor to this path and query instead. */
  redirectTo?: string
  /** The request without its prefix: everything downstream sees this one. */
  request: NextRequest
  /** Forwarded as x-jeffi-locale; null serves the store's default. */
  locale: Locale | null
  /** The path without its prefix, for hreflang links. */
  path: string
  finish: (response: NextResponse) => NextResponse
}

const NOT_STOREFRONT = /^(ecom|certificate|public|img|www)\./

function isStorefront(hostname: string): boolean {
  const app = currentApp()
  if (app !== null && app !== 'storefront') return false
  return !appFromHost(hostname) && !isControllerHost(hostname) && !NOT_STOREFRONT.test(hostname)
}

/** Null for an unknown tenant host, which the middleware answers itself. */
async function localesFor(hostname: string): Promise<StoreLocales | null> {
  const tenant = await resolveTenantFromHost(hostname).catch(() => null)
  if (tenant) return runWithTenantContext(tenant, () => getStoreLocales())
  const parsed = slugFromHost(hostname)
  return parsed.slug || parsed.isCustomDomain ? null : getStoreLocales()
}

// The rewrite and redirect fix-ups for a request that arrived with a prefix.
function keepPrefix(response: NextResponse, target: URL, hostname: string, locale: Locale, fallback: Locale): NextResponse {
  // A pass-through would route the prefixed path, which no page has.
  if (response.headers.get('x-middleware-next') === '1') {
    response.headers.delete('x-middleware-next')
    response.headers.set('x-middleware-rewrite', target.toString())
  }
  const location = response.headers.get('location')
  if (location) {
    const next = new URL(location, target)
    if (next.hostname === hostname.split(':')[0]) {
      next.pathname = localizeHref(next.pathname, locale, fallback)
      response.headers.set('location', next.toString())
    }
  }
  return response
}

// A page opened by a prefixed link (/ar/login) sets no cookie, but its API calls name it in the Referer. This host's only.
function refererLocale(request: NextRequest, hostname: string): Locale | null {
  const referer = request.headers.get('referer')
  if (!referer) return null
  let from: URL
  try {
    from = new URL(referer)
  } catch {
    return null
  }
  if (from.hostname.toLowerCase() !== hostname.split(':')[0].toLowerCase()) return null
  const split = splitLocalePrefix(from.pathname)
  return split.locale && isLocalizablePath(split.pathname) ? split.locale : null
}

export async function storefrontLocale(request: NextRequest, hostname: string): Promise<StorefrontLocale | null> {
  if (!isStorefront(hostname)) return null
  const { pathname, search, searchParams } = request.nextUrl
  const split = splitLocalePrefix(pathname)
  const prefix = split.locale && isLocalizablePath(split.pathname) ? split.locale : null
  const path = prefix ? split.pathname : pathname
  const plain: StorefrontLocale = { request, locale: null, path, finish: response => response }
  const cookie = matchLocale(request.cookies.get(LOCALE_COOKIE)?.value)
  const navigation = request.method === 'GET' || request.method === 'HEAD'
  // Never for a GET: the CDN may keep its answer under a key that holds the language cookie, not the Referer.
  const referred = !prefix && !cookie && !navigation && !isLocalizablePath(path) ? refererLocale(request, hostname) : null
  if (!prefix && !cookie && !referred) return plain
  const locales = await localesFor(hostname)
  if (!locales) return plain
  const { defaultLocale, enabled } = locales

  if (prefix) {
    const offered = prefix !== defaultLocale && enabled.includes(prefix)
    // The default has no prefix, and a language the store dropped goes back to it.
    if (!offered && navigation) return { ...plain, redirectTo: path + search }
    const target = new URL(request.url)
    target.pathname = path
    const inner = new NextRequest(target, { method: request.method, headers: request.headers })
    return {
      request: inner,
      locale: offered ? prefix : null,
      path,
      finish: response => keepPrefix(response, target, hostname, offered ? prefix : defaultLocale, defaultLocale),
    }
  }

  const wanted = cookie ?? referred
  const chosen = wanted && enabled.includes(wanted) ? wanted : null
  if (!chosen) return plain
  // API calls have no prefix: they answer in the language the visitor picked, else in that of the page that called.
  if (!isLocalizablePath(path)) return { ...plain, locale: chosen }
  // Their own choice (never Accept-Language) sends an unprefixed page to its prefixed address.
  if (chosen !== defaultLocale && navigation && !searchParams.has('preview')) {
    return { ...plain, redirectTo: localizeHref(path, chosen, defaultLocale) + search }
  }
  return plain
}
