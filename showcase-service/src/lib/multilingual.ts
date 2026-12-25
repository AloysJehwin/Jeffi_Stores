import { cache } from 'react'
import { cookies } from 'next/headers'
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, matchLocale, offeredLocales, type Locale } from '@jeffi/i18n'
import { showcaseMultilingualActive, translateShowcase, type TranslatableSite } from '@/lib/showcase/multilingual'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'

/** The language a site is written in. */
export const sourceLocale = (site: Pick<ShowcaseSiteRow, 'business'>): Locale => (isLocale(site.business.language) ? site.business.language : DEFAULT_LOCALE)

/**
 * The Multilingual add-on for this request: whether it is paid (footer shown), the language the visitor chose (their
 * cookie, not their browser's) and the page translated into it. Off, or in the site's own language: nothing changes.
 */
export const multilingualFor = cache(async (site: ShowcaseSiteRow): Promise<{ active: boolean; locale: Locale; translated: TranslatableSite | null }> => {
  const source = sourceLocale(site)
  if (!(await showcaseMultilingualActive(site))) return { active: false, locale: source, translated: null }
  // The languages the footer lists: a beta one is a store's to offer.
  const locale = matchLocale((await cookies()).get(LOCALE_COOKIE)?.value, offeredLocales()) ?? source
  return { active: true, locale, translated: locale === source ? null : await translateShowcase(site, locale, source).catch(() => null) }
})
