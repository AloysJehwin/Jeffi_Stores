import 'server-only'
import { SHOWCASE_ITEMS, SHOWCASE_MONTHLY_ITEMS, SHOWCASE_PRICES_INR, bookItem, toMoney, type Money, type ShowcaseItem } from '@jeffi/pricing'
import { priceCountry } from './item-price'
import { bookMoney, localAmount } from './plan-price-book'
import { planPricesFor } from './plan-prices'

// The five Showcase prices (the site a month, more languages a month, the custom design, a picture, an AI change) as the
// pages, the call and the charge all give them: one read of the price book for a country or a store.

export interface ShowcasePrice {
  id: ShowcaseItem
  /** As paid, in the book's currency; India's with its GST in it. */
  money: Money
  /** The amount as the reader's language writes it: "₹199", "$2.50". */
  text: string
  /** Paid each month (the site, more languages); the others once. */
  monthly: boolean
  /** Free uses a week before the price applies (the AI change). */
  freePerWeek?: number
}

export type ShowcasePrices = Record<ShowcaseItem, ShowcasePrice>

/**
 * India's prices in rupees; abroad the country's own once its prices are confirmed and billing charges its currency,
 * rupees until then. With `tenantId` that store's country (unless `country` is given) and the price version it pays.
 */
export async function showcasePrices(where: { tenantId?: string | null; country?: string | null } = {}, locale?: string): Promise<ShowcasePrices> {
  const book = await planPricesFor(await priceCountry(where), { tenantId: where.tenantId || null })
  const entries = SHOWCASE_ITEMS.map((id): [ShowcaseItem, ShowcasePrice] => {
    // Every book lists the five; a missing one is converted rather than shown in rupees to a store abroad.
    const money = bookItem(book, id) ?? toMoney(localAmount(book, SHOWCASE_PRICES_INR[id]), book.currency)
    const free = book.units.find(u => u.id === id)?.freePerWeek
    return [id, { id, money, text: bookMoney(book, money.amount, locale), monthly: SHOWCASE_MONTHLY_ITEMS.includes(id), ...(free ? { freePerWeek: free } : {}) }]
  })
  return Object.fromEntries(entries) as ShowcasePrices
}
