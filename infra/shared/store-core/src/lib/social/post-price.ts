import { askedPrice, type AskedPrice } from '@/lib/catalog/asked-price'

// How a post says a price, in the composer and in automatic posts alike. Client-safe.

export interface PostPrice extends Omit<AskedPrice, 'price'> {
  price: number | null
  oldPrice?: number | null
}

/** Fills {price} and {old_price}. `from` is "From {price}" in the language of the post; after a word it starts small ("now from …"). */
export function fillPrices(text: string, p: PostPrice, money: (amount: number) => string, from?: string): string {
  const plain = p.price ? askedPrice({ price: p.price, pack: p.pack }, money) : ''
  const full = p.price ? askedPrice({ price: p.price, varies: p.varies, pack: p.pack }, money, from) : ''
  const inside = full.startsWith(plain) ? full : full.charAt(0).toLowerCase() + full.slice(1)
  return text
    .replace(/([\p{L}\p{N}](?:[^\S\n]|[,(])*)?\{price\}/gu, (_match, before?: string) => (before ? before + inside : full))
    .replace(/\{old_price\}/g, () => (p.oldPrice ? money(p.oldPrice) : ''))
}
