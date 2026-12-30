import { perPack, type SoldPack } from '../../../../infra/shared/api-contracts/src/sold-as'
import { unitSymbol } from '../../../../infra/shared/api-contracts/src/unit-symbol'
import { money } from './format'

type Price = number | string | null | undefined

/** "₹236.00", or "₹236.00 / box" where a pack is sold. */
export const packMoney = (price: Price, pack?: SoldPack | null): string => perPack(money(price), pack, unitSymbol)

/** packMoney on a card; `from` words it for a product with options. */
export function cardPrice(price: Price, of: { hasVariants?: boolean | null; pack?: SoldPack | null }, from: (price: string) => string): string {
  const text = packMoney(price, of.pack)
  return of.hasVariants ? from(text) : text
}
