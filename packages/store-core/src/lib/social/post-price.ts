import { unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'

// How a post says a price, in the composer and in automatic posts alike. Client-safe.

export interface PostPrice {
  /** What the shop asks: the lowest option's price, a whole pack's where only packs are sold. */
  price: number | null
  oldPrice?: number | null
  /** The options cost differently, so the price reads "From …". */
  varies?: boolean
  /** The name of the pack the price is for. */
  pack?: string | null
}

/** Fills {price} and {old_price}. `from` is "From {price}" in the language of the post; after a word it starts small ("now from …"). */
export function fillPrices(text: string, p: PostPrice, money: (amount: number) => string, from = 'From {price}'): string {
  const plain = p.price ? money(p.price) + (p.pack ? ` / ${unitSymbol(p.pack)}` : '') : ''
  const full = plain && p.varies ? from.replace('{price}', () => plain) : plain
  const inside = full.startsWith(plain) ? full : full.charAt(0).toLowerCase() + full.slice(1)
  return text
    .replace(/([\p{L}\p{N}](?:[^\S\n]|[,(])*)?\{price\}/gu, (_match, before?: string) => (before ? before + inside : full))
    .replace(/\{old_price\}/g, () => (p.oldPrice ? money(p.oldPrice) : ''))
}
