import 'server-only'
import { SHOWCASE_ITEMS, type ShowcaseItem } from '@jeffi/pricing'
import { showcasePrices } from '@controller/lib/region/showcase-prices'
import { listedPrice, type PriceView } from './price-view'
import { requestLocale } from './request-locale'

/**
 * The five prices to show for a workspace or a country, in the reader's language. India's list while the price book
 * can't be read, so no answer fails over a price: what charges one asks itemPriceFor and refuses instead.
 */
export async function shownPrices(where: { tenantId?: string | null; country?: string | null } = {}, locale?: string): Promise<Record<ShowcaseItem, PriceView>> {
  let prices: Awaited<ReturnType<typeof showcasePrices>> | null = null
  try {
    prices = await showcasePrices(where, locale ?? (await requestLocale()))
  } catch (err) {
    console.warn('[showcase] prices unread, showing the list:', err instanceof Error ? err.message : err)
  }
  const entries = SHOWCASE_ITEMS.map((id): [ShowcaseItem, PriceView] => [id, prices ? { ...prices[id].money, text: prices[id].text } : listedPrice(id)])
  return Object.fromEntries(entries) as Record<ShowcaseItem, PriceView>
}
