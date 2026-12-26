import { unitSymbol } from '@jeffi/api-contracts/src/unit-symbol'

// What the shop asks for a product, in words put together in code: a post, a chat. Client-safe.

export interface AskedPrice {
  /** The lowest option's price, a whole pack's where only packs are sold. */
  price: number
  /** The options cost differently, so the price reads "From …". */
  varies?: boolean
  /** The name of the pack the price is for. */
  pack?: string | null
}

/** "₹100", "₹236 / box", "From ₹100". `from` is "From {price}" in the reader's language. */
export function askedPrice(p: AskedPrice, money: (amount: number) => string, from = 'From {price}'): string {
  const plain = money(p.price) + (p.pack ? ` / ${unitSymbol(p.pack)}` : '')
  return p.varies ? from.replace('{price}', () => plain) : plain
}
