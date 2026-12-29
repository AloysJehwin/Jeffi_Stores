import { cache } from 'react'
import { cookies } from 'next/headers'
import { DEFAULT_LOCALE, LOCALE_COOKIE, isLocale, matchLocale, offeredLocales, type Locale } from '@jeffi/i18n'
import { showcaseMultilingualActive, translateShowcase, type TranslatableSite } from '@/lib/showcase/multilingual'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { currentSite } from './site'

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

/** The language the page on this host is shown in: the site's own, or the one a visitor chose with the add-on; null off a site. */
export const pageLocale = cache(async (): Promise<Locale | null> => {
  const site = await currentSite().catch(() => null)
  if (!site) return null
  if (site.status === 'draft') return sourceLocale(site)
  return (await multilingualFor(site).catch(() => null))?.locale ?? sourceLocale(site)
})
