// What a Showcase site costs: hosting and more languages every month; a custom design, a picture made by AI and an AI
// change after the week's free one, once each. India's prices are here, in rupees with GST in them. The price book
// (controller-service/src/lib/region/plan-prices.ts) carries them as lines and uses, a country abroad with its own fixed
// amounts once the founder confirms them (country_price_sets); itemPriceFor (lib/region/item-price.ts) gives one of them.
import type { Money } from './money'

export const SHOWCASE_ITEMS = ['showcase_site', 'showcase_multilingual', 'showcase_redesign', 'showcase_picture', 'studio_change'] as const
export type ShowcaseItem = (typeof SHOWCASE_ITEMS)[number]

/** Charged every month; the others once per use. */
export const SHOWCASE_MONTHLY_ITEMS: readonly ShowcaseItem[] = ['showcase_site', 'showcase_multilingual']

/** India's prices, in rupees, GST in them. */
export const SHOWCASE_PRICES_INR: Readonly<Record<ShowcaseItem, number>> = {
  showcase_site: 200,
  showcase_multilingual: 99,
  showcase_redesign: 199,
  showcase_picture: 20,
  studio_change: 20,
}

/** The part of a price book an item is read from. */
export interface ItemBook {
  currency: string
  addons: readonly { id: string; month: { total: number } }[]
  units: readonly { id: string; amount: number }[]
}

/** A line's month or one use, as paid, with the book's currency; null when the book has no such price. */
export function bookItem(book: ItemBook, id: string): Money | null {
  const line = book.addons.find(a => a.id === id)
  if (line) return { amount: line.month.total, currency: book.currency }
  const use = book.units.find(u => u.id === id)
  return use ? { amount: use.amount, currency: book.currency } : null
}
