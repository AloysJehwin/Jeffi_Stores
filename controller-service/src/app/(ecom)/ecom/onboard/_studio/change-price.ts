import { priceOf, readPrice, sentPrice, type ShownPrice } from '../../_ui/shown-price'
import type { StudioView } from './api'

// What an AI change costs past the week's free ones: rupees, or the wallet's own currency once the allowance names the
// price with it.

export type ChangeAllowance = StudioView['allowance']

const asPrice = (a: ChangeAllowance) => ({ priceInr: a.correctionPriceInr, price: a.correctionPrice })

export const changePrice = (a: ChangeAllowance): ShownPrice => priceOf(asPrice(a))

/** The price a paid change was confirmed at, as its request carries it. */
export const sentChange = (a: ChangeAllowance) => sentPrice(asPrice(a))

/** What an answer says a change took from the wallet: in rupees, and beside it in the currency it was charged in. */
export interface Taken {
  chargedInr?: unknown
  charged?: unknown
}

/** That as text; null for a free change. */
export function chargedText(answer: Taken, locale: string): string | null {
  const taken = readPrice({ price: answer.charged, priceInr: answer.chargedInr }, locale)
  return taken && taken.amount > 0 ? taken.text : null
}
