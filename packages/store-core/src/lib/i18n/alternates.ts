// hreflang links for storefront pages. A store with one language gets none, as before.
import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { LOCALE_HEADER, asLocale, localizeHref, type Locale } from '@jeffi/i18n'
import { siteOrigin } from '@/app-shell/site-origin'
import { getStoreLocales, type StoreLocales } from './store-locales'

type SitemapEntry = MetadataRoute.Sitemap[number]
type Languages = NonNullable<NonNullable<SitemapEntry['alternates']>['languages']>
/** A page's own path in some languages (a translated slug); the others use the default path. No prefixes. */
export type LocalizedPaths = Partial<Record<string, string>>

/**
 * The languages a page is offered in: all the store's, or with `translated` only the default and those of them. A page
 * whose own text is not translated is the default page with translated menus, a duplicate for search engines.
 */
function offeredLocales(locales: StoreLocales, translated?: readonly string[]): Locale[] {
  return translated ? locales.enabled.filter(l => l === locales.defaultLocale || translated.includes(l)) : locales.enabled
}

/** `path` carries no language prefix. */
export function languageAlternates(origin: string, path: string, locales: StoreLocales, paths?: LocalizedPaths, translated?: readonly string[]): Languages | undefined {
  const offered = offeredLocales(locales, translated)
  if (offered.length < 2) return undefined
  const url = (locale: string) => origin + localizeHref(paths?.[locale] ?? path, locale, locales.defaultLocale)
  return {
    ...Object.fromEntries(offered.map(locale => [locale, url(locale)])),
    'x-default': url(locales.defaultLocale),
  } as Languages
}

type LocalizableEntry = SitemapEntry & { paths?: LocalizedPaths; translated?: readonly string[] }

function plain(entry: LocalizableEntry): SitemapEntry {
  const out = { ...entry }
  delete out.paths
  delete out.translated
  return out
}

/**
 * Each page once per language it is offered in, every entry listing the others. An entry's `paths` are its translated
 * slugs; `translated`, when set, the languages its own text is translated into.
 */
export function localizeSitemap(entries: LocalizableEntry[], origin: string, locales: StoreLocales): MetadataRoute.Sitemap {
  if (locales.enabled.length < 2) return entries.some(e => e.paths || e.translated) ? entries.map(plain) : entries
  return entries.flatMap(({ paths, translated, ...entry }) => {
    const path = entry.url.slice(origin.length) || '/'
    const languages = languageAlternates(origin, path, locales, paths, translated)
    return offeredLocales(locales, translated).map(locale => ({
      ...entry,
      url: origin + localizeHref(paths?.[locale] ?? path, locale, locales.defaultLocale),
      ...(languages ? { alternates: { languages } } : {}),
    }))
  })
}

/**
 * `alternates` for a storefront page's metadata. A page that sets its own canonical uses this. With `translated`, a
 * language the page's text is not translated into canonicalises to the default language's page.
 */
export async function storeAlternates(path: string, paths?: LocalizedPaths, translated?: readonly string[]) {
  const [origin, locales, h] = await Promise.all([siteOrigin(), getStoreLocales(), headers()])
  const current = asLocale(h.get(LOCALE_HEADER), locales.defaultLocale)
  const served = offeredLocales(locales, translated).includes(current) ? current : locales.defaultLocale
  return {
    canonical: origin + localizeHref(paths?.[served] ?? path, served, locales.defaultLocale),
    languages: languageAlternates(origin, path, locales, paths, translated),
  }
}

/** `path` (no prefix) in the request's language: where a storefront redirect goes. */
export async function requestLocalePath(path: string): Promise<string> {
  const [locales, h] = await Promise.all([getStoreLocales(), headers()])
  return localizeHref(path, asLocale(h.get(LOCALE_HEADER), locales.defaultLocale), locales.defaultLocale)
}
