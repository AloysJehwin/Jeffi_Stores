import 'server-only'
import { SHOWCASE_ITEMS, SHOWCASE_PRICES_INR, type ShowcaseItem } from '@jeffi/pricing'
import { intlSignupsEnabled } from '@controller/lib/region/intl-signups'
import { showcasePrices } from '@controller/lib/region/showcase-prices'
import { visitorCountry } from '../_visitor/country'
import { rupeePrice, type ShownPrice } from './shown-price'

export type PagePrices = Record<ShowcaseItem, ShownPrice>

/**
 * The five Showcase prices for one page: a store's own with `tenantId`, else the country's. Read once at the top and
 * passed down. India's list while the price book can't be read, so a page never fails over a price.
 */
export async function pagePrices(where: { tenantId?: string | null; country?: string | null }, locale?: string): Promise<PagePrices> {
  const prices = await showcasePrices(where, locale).catch(() => null)
  const entries = SHOWCASE_ITEMS.map((id): [ShowcaseItem, ShownPrice] => [id, prices ? { ...prices[id].money, text: prices[id].text } : rupeePrice(SHOWCASE_PRICES_INR[id])])
  return Object.fromEntries(entries) as PagePrices
}

/** The same for someone without a store: the country in the address (?country=), as the pricing page reads it. */
export async function visitorPrices(asked: unknown, locale?: string): Promise<PagePrices> {
  return pagePrices({ country: visitorCountry(asked, !!asked && (await intlSignupsEnabled())) }, locale)
}
