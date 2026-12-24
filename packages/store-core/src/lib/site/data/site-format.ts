import { getLocale } from 'next-intl/server'
import { getAppRegion } from '@/lib/i18n/store-formatters'
import { moneyFormat, type MoneyFormat } from './format'

export interface SiteFormat {
  money: MoneyFormat
  timeZone: string
}

/** Theme prices and dates in the store's currency and zone: India's on the platform, and outside a request. */
export async function siteFormat(): Promise<SiteFormat> {
  const [locale, region] = await Promise.all([getLocale().catch(() => undefined), getAppRegion()])
  return { money: moneyFormat(region.currency, locale), timeZone: region.timeZone }
}
