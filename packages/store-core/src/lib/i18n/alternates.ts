// hreflang links for storefront pages. A store with one language gets none, as before.
import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { LOCALE_HEADER, asLocale, localizeHref } from '@jeffi/i18n'
import { siteOrigin } from '@/app-shell/site-origin'
import { getStoreLocales, type StoreLocales } from './store-locales'

type SitemapEntry = MetadataRoute.Sitemap[number]
type Languages = NonNullable<NonNullable<SitemapEntry['alternates']>['languages']>
/** A page's own path in some languages (a translated slug); the others use the default path. No prefixes. */
export type LocalizedPaths = Partial<Record<string, string>>

/** `path` carries no language prefix. */
export function languageAlternates(origin: string, path: string, locales: StoreLocales, paths?: LocalizedPaths): Languages | undefined {
  if (locales.enabled.length < 2) return undefined
  const url = (locale: string) => origin + localizeHref(paths?.[locale] ?? path, locale, locales.defaultLocale)
  return {
    ...Object.fromEntries(locales.enabled.map(locale => [locale, url(locale)])),
    'x-default': url(locales.defaultLocale),
  } as Languages
}

function withoutPaths(entry: SitemapEntry & { paths?: LocalizedPaths }): SitemapEntry {
  const out = { ...entry }
  delete out.paths
  return out
}

/** Each page once per language, every entry listing the others. An entry's `paths` are its translated slugs. */
export function localizeSitemap(
  entries: (SitemapEntry & { paths?: LocalizedPaths })[],
  origin: string,
  locales: StoreLocales
): MetadataRoute.Sitemap {
  if (locales.enabled.length < 2) return entries.some(e => e.paths) ? entries.map(withoutPaths) : entries
  return entries.flatMap(({ paths, ...entry }) => {
    const path = entry.url.slice(origin.length) || '/'
    const languages = languageAlternates(origin, path, locales, paths)
    return locales.enabled.map(locale => ({
      ...entry,
      url: origin + localizeHref(paths?.[locale] ?? path, locale, locales.defaultLocale),
      alternates: { languages },
    }))
  })
}

/** `alternates` for a storefront page's metadata. A page that sets its own canonical uses this. */
export async function storeAlternates(path: string, paths?: LocalizedPaths) {
  const [origin, locales, h] = await Promise.all([siteOrigin(), getStoreLocales(), headers()])
  const current = asLocale(h.get(LOCALE_HEADER), locales.defaultLocale)
  return {
    canonical: origin + localizeHref(paths?.[current] ?? path, current, locales.defaultLocale),
    languages: languageAlternates(origin, path, locales, paths),
  }
}

/** `path` (no prefix) in the request's language: where a storefront redirect goes. */
export async function requestLocalePath(path: string): Promise<string> {
  const [locales, h] = await Promise.all([getStoreLocales(), headers()])
  return localizeHref(path, asLocale(h.get(LOCALE_HEADER), locales.defaultLocale), locales.defaultLocale)
}
