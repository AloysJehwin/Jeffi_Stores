import { getBusinessValues } from '@/lib/catalog/site-controls'
import { queryMany, queryOne } from '@/lib/shared/db'

// Site Controls › Orders: how many different items a cart may hold (blank = no limit), retail and business alike.
// A product, a variant and a sub-variant each count as one, whatever the quantity or pack.
// Saved-for-later lines don't count, and digital products never enter the cart.

export interface CartLimitLine {
  product_id: string
  variant_id?: string | null
  sub_variant_id?: string | null
}

/** What counts as one item under the limit. */
export const cartItemKey = (l: CartLimitLine) => `${l.product_id}:${l.variant_id || ''}:${l.sub_variant_id || ''}`

const heldItems = (userId: string) =>
  queryMany<CartLimitLine>(
    `SELECT DISTINCT ci.product_id, ci.variant_id, ci.sub_variant_id FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = $1 AND COALESCE(ci.saved_for_later, FALSE) = FALSE AND NOT COALESCE(p.is_digital, FALSE)`,
    [userId]
  )

async function productLimit(): Promise<number | null> {
  return (await getBusinessValues()).maxCartProducts || null
}

/** The limit when bringing this item into the cart would pass it, else null. */
export async function cartFullFor(userId: string, line: CartLimitLine): Promise<number | null> {
  const max = await productLimit()
  if (!max) return null
  const held = await heldItems(userId)
  return held.length >= max && !held.some(h => cartItemKey(h) === cartItemKey(line)) ? max : null
}

/** Checkout's refusal, in English like the stock checks, when the cart holds too many different items. */
export async function cartLimitError(lines: CartLimitLine[]): Promise<string | null> {
  const max = await productLimit()
  if (!max || new Set(lines.map(cartItemKey)).size <= max) return null
  return `Your cart can hold at most ${max} different items. Remove some to continue.`
}

export interface CartFit {
  max: number | null
  total: number
  fit: number
  /** cartItemKey() of the lines that don't fit; callers skip them. */
  skip: Set<string>
  /** Their names, for the message. */
  names: string[]
}

/** For bulk refills (reorder, restore-to-cart): which of these items still fit under the limit, in order. */
export async function fitToCart(userId: string, lines: CartLimitLine[]): Promise<CartFit> {
  const items = new Map(lines.map(l => [cartItemKey(l), l]))
  const max = await productLimit()
  const none: CartFit = { max: null, total: items.size, fit: items.size, skip: new Set(), names: [] }
  if (!max || items.size === 0) return none
  const have = new Set((await heldItems(userId)).map(cartItemKey))
  let room = Math.max(0, max - have.size)
  const left: CartLimitLine[] = []
  for (const [key, line] of items) {
    if (have.has(key)) continue
    if (room > 0) room--
    else left.push(line)
  }
  if (left.length === 0) return { ...none, max }
  const ids = (pick: (l: CartLimitLine) => string | null | undefined) => [...new Set(left.map(pick).filter((v): v is string => !!v))]
  const rows = await queryMany<{ id: string; name: string }>(
    `SELECT id, name FROM products WHERE id = ANY($1::uuid[])
     UNION ALL SELECT id, variant_name FROM product_variants WHERE id = ANY($2::uuid[])
     UNION ALL SELECT id, sub_variant_name FROM product_sub_variants WHERE id = ANY($3::uuid[])`,
    [ids(l => l.product_id), ids(l => l.variant_id), ids(l => l.sub_variant_id)]
  )
  const byId = new Map(rows.map(r => [r.id, r.name]))
  const nameOf = (l: CartLimitLine) =>
    [byId.get(l.product_id) ?? l.product_id, byId.get(l.variant_id ?? ''), byId.get(l.sub_variant_id ?? '')].filter(Boolean).join(' ')
  return { max, total: items.size, fit: items.size - left.length, skip: new Set(left.map(cartItemKey)), names: left.map(nameOf) }
}
