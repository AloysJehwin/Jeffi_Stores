'use client'

import { useShopperPrices } from './useShopperPrices'

/** A store price inside a server-rendered section, which cannot read the store's currency itself. `plain` drops
 *  forced zeros, as product cards do. */
export default function ShopperPrice({ amount, plain = false }: { amount: number; plain?: boolean }) {
  const prices = useShopperPrices()
  return <>{plain ? prices.plain(amount) : prices.money(amount)}</>
}

/** `text` with each `{amount}` replaced by the store price, product-card style. */
export function WithShopperPrice({ text, amount }: { text: string; amount: number }) {
  const prices = useShopperPrices()
  // A function, so the "$" of a dollar price is not read as a replacement pattern.
  return <>{text.includes('{amount}') ? text.replace(/\{amount\}/g, () => prices.plain(amount)) : text}</>
}
