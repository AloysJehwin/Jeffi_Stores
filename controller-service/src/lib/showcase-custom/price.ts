import 'server-only'
import { RUPEE, toMoney } from '@jeffi/pricing'
import { itemPriceFor } from '@controller/lib/region/item-price'
import type { Price } from './types'

// The custom design's price, read here only, and what a try took for it. The wallet's ledger counts in rupees: a price in
// the store's own currency is taken at the wallet's rate (showcase/wallet-price.ts) and recorded as it was confirmed.

/** What a custom design costs the workspace now, in its currency; null where there is no such price. */
export const customPrice = (tenantId: string | null): Promise<Price | null> => itemPriceFor('showcase_redesign', { tenantId })

/** The rupees a try took, in the price's currency. Another currency than rupees is taken whole or not at all, so it is the price itself. */
export const takenAs = (price: Price | null | undefined, inr: number): Price =>
  !price || price.currency === RUPEE ? toMoney(Number(inr) || 0, RUPEE) : { amount: inr > 0 ? price.amount : 0, currency: price.currency }
