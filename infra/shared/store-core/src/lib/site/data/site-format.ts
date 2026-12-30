import { getLocale, getTranslations } from 'next-intl/server'
import { getAppRegion, regionFormatters } from '@/lib/i18n/store-formatters'
import { unitWords } from '@/lib/catalog/unit-words'
import { moneyFormat, packText, type MoneyFormat, type PackText } from './format'

export interface SiteFormat {
  money: MoneyFormat
  timeZone: string
  /** The words of a pack's price; undefined outside a request (soldPrice then writes them as the store does). */
  pack?: PackText
}

/** Theme prices and dates in the store's currency and zone: India's on the platform, and outside a request. */
export async function siteFormat(): Promise<SiteFormat> {
  const [locale, region, words] = await Promise.all([
    getLocale().catch(() => undefined),
    getAppRegion(),
    Promise.all([getTranslations('ui.units'), getTranslations('ui.quantity')]).catch(() => undefined),
  ])
  const money = moneyFormat(region.currency, locale)
  if (!locale || !words) return { money, timeZone: region.timeZone }
  const [units, quantity] = words
  const { number } = regionFormatters(locale, region)
  const pack = packText(unitWords(units, locale), (n, digits) => number(n, { maximumFractionDigits: digits }), value => quantity('min', { value }))
  return { money, timeZone: region.timeZone, pack }
}
