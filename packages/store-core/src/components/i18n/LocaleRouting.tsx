'use client'

// What client code needs to know about languages: the current one, those on offer, and whether URLs carry a prefix.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { DEFAULT_LOCALE, localizeHref, splitLocalePrefix, type Locale } from '@jeffi/i18n'

export type LocaleRoutingValue = {
  locale: Locale
  defaultLocale: Locale
  enabled: Locale[]
  /** True on the storefront only. */
  prefixed: boolean
  /** The path a store's pages stand under when they are shown inside another site (a store preview's link). */
  base?: string
}

// Without a provider everything behaves as an English-only app.
const NONE: LocaleRoutingValue = { locale: DEFAULT_LOCALE, defaultLocale: DEFAULT_LOCALE, enabled: [DEFAULT_LOCALE], prefixed: false }

const LocaleRoutingContext = createContext<LocaleRoutingValue>(NONE)

export function LocaleRoutingProvider({ value, children }: { value: LocaleRoutingValue; children: ReactNode }) {
  // A refresh sends an equal value as a new object; consumers keep the old one.
  const enabled = value.enabled.join(',')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const kept = useMemo(() => value, [value.locale, value.defaultLocale, value.prefixed, value.base, enabled])
  return <LocaleRoutingContext.Provider value={kept}>{children}</LocaleRoutingContext.Provider>
}

export const useLocaleRouting = () => useContext(LocaleRoutingContext)

/** `/cart` as `<base>/cart`; other sites, anchors and a path that already stands there stay as they are. */
function under(base: string, href: string) {
  if (!/^\/(?![/\\])/.test(href) || href === base || href.startsWith(`${base}/`)) return href
  return href === '/' ? base : base + href
}

/** A same-site href in the current language, or under the path the pages are shown at. */
export function useLocalizedHref() {
  const { locale, defaultLocale, prefixed, base } = useLocaleRouting()
  return useCallback(
    (href: string) => (prefixed ? localizeHref(href, locale, defaultLocale) : base ? under(base, href) : href),
    [locale, defaultLocale, prefixed, base],
  )
}

/** useRouter whose push, replace and prefetch keep the language. */
export function useLocaleRouter() {
  const router = useRouter()
  const localize = useLocalizedHref()
  return useMemo(
    () => ({
      ...router,
      // No second argument unless the caller gave one, as with the plain router.
      push: (href: string, options?: Parameters<typeof router.push>[1]) => (options ? router.push(localize(href), options) : router.push(localize(href))),
      replace: (href: string, options?: Parameters<typeof router.replace>[1]) => (options ? router.replace(localize(href), options) : router.replace(localize(href))),
      prefetch: (href: string) => router.prefetch(localize(href)),
    }),
    [router, localize],
  )
}

/** usePathname without the language prefix, for comparing with a route. */
export function useBarePathname() {
  const { prefixed } = useLocaleRouting()
  const pathname = usePathname()
  return prefixed && pathname ? splitLocalePrefix(pathname).pathname : pathname
}
