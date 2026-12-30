// The store's formatters: the request's language with the store's currency, zone and country. The store apps read the
// store's region; the controller and Showcase are the platform and keep India's, so a store's settings never move them.
// Client components use hooks/useStoreFormatters; platform charges use hooks/usePlatformMoney.
import { getLocale } from 'next-intl/server'
import { createFormatters, type Formatters } from '@jeffi/i18n'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { requestBox } from '@/lib/shared/request-box'
import { intlApp, type IntlApp } from './surfaces'

const STORE_APPS: ReadonlySet<IntlApp> = new Set<IntlApp>(['storefront', 'admin', 'business'])

const previewed = requestBox<StoreRegion>()

/** The platform's preview of a store that doesn't run yet: the rest of this page is drawn in that store's region. */
export function previewRegion(region: StoreRegion): void {
  const box = previewed()
  if (box) box.current = region
}

/** The region `app` formats in: the store's in the store apps, India's on the platform. Never throws. */
export async function getAppRegion(app: IntlApp = intlApp()): Promise<StoreRegion> {
  return previewed()?.current ?? (STORE_APPS.has(app) ? getStoreRegion() : INDIA_REGION)
}

/** What formatters read of a region. English is written as in `country`; India's without one. */
export type FormatRegion = Pick<StoreRegion, 'currency' | 'timeZone'> & Partial<Pick<StoreRegion, 'country'>>

/** Formatters bound to a language and a region; with no region, India's (the formatters' own defaults). */
export function regionFormatters(locale: string, region?: FormatRegion | null): Formatters {
  return createFormatters(locale, { currency: region?.currency, timeZone: region?.timeZone, country: region?.country })
}

/** Server formatters in `locale` (else the request's language) and this app's region. */
export async function getStoreFormatters(locale?: string): Promise<Formatters> {
  const [language, region] = await Promise.all([locale ?? getLocale(), getAppRegion()])
  return regionFormatters(language, region)
}
