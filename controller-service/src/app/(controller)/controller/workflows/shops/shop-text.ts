import { countryName } from '@jeffi/i18n'
import { OPEN_COUNTRIES, type ShopWay } from '@controller/lib/outreach/shops/contact-rules'
import type { ShopRow } from '@controller/lib/outreach/shops/model'
import { regionOf, SHOP_REGIONS } from '@controller/lib/outreach/shops/regions'

export const WAY_TONE: Record<ShopWay, 'green' | 'amber'> = { call: 'green', mail: 'green', mail_check: 'amber' }
export const siteHost = (url: string) => new URL(url).hostname.replace(/^www\./, '')
export const shopPlace = (s: ShopRow) => [s.city, regionOf(s.region)?.name].filter(Boolean).join(', ')

/** The states to choose from, country by country. With several countries each state names its own. */
export function stateChoices(codes: string[], locale: string): { value: string; label: string }[] {
  const listed = new Set(codes)
  const several = new Set(codes.map(c => c.slice(0, 2))).size > 1
  return OPEN_COUNTRIES.flatMap(c => SHOP_REGIONS[c].filter(r => listed.has(r.code)).map(r => ({ value: r.code, label: several ? `${r.name} (${countryName(c, locale)})` : r.name })))
}
