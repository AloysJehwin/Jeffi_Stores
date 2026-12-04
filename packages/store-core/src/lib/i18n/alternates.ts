// hreflang links for storefront pages. A store with one language gets none, as before.
import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { LOCALE_HEADER, asLocale, localizeHref } from '@jeffi/i18n'
import { siteOrigin } from '@/app-shell/site-origin'
import { getStoreLocales, type StoreLocales } from './store-locales'

type SitemapEntry = MetadataRoute.Sitemap[number]
type Languages = NonNullable<NonNullable<SitemapEntry['alternates']>['languages']>

/** `path` carries no language prefix. */
export function languageAlternates(origin: string, path: string, locales: StoreLocales): Languages | undefined {
  if (locales.enabled.length < 2) return undefined
  const url = (locale: string) => origin + localizeHref(path, locale, locales.defaultLocale)
  return {
    ...Object.fromEntries(locales.enabled.map(locale => [locale, url(locale)])),
    'x-default': url(locales.defaultLocale),
  } as Languages
}

/** Each page once per language, every entry listing the others. */
export function localizeSitemap(entries: MetadataRoute.Sitemap, origin: string, locales: StoreLocales): MetadataRoute.Sitemap {
  if (locales.enabled.length < 2) return entries
  return entries.flatMap(entry => {
    const path = entry.url.slice(origin.length) || '/'
    const languages = languageAlternates(origin, path, locales)
    return locales.enabled.map(locale => ({
      ...entry,
      url: origin + localizeHref(path, locale, locales.defaultLocale),
      alternates: { languages },
    }))
  })
}

/** `alternates` for a storefront page's metadata. A page that sets its own canonical uses this. */
export async function storeAlternates(path: string) {
  const [origin, locales, h] = await Promise.all([siteOrigin(), getStoreLocales(), headers()])
  const current = asLocale(h.get(LOCALE_HEADER), locales.defaultLocale)
  return {
    canonical: origin + localizeHref(path, current, locales.defaultLocale),
    languages: languageAlternates(origin, path, locales),
  }
}
