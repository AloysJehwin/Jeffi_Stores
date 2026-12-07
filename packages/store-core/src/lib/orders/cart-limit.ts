import { getBusinessValues } from '@/lib/catalog/site-controls'
import { queryMany, queryOne } from '@/lib/shared/db'

// Site Controls › Orders: how many different products a cart may hold (blank = no limit), retail and business alike.
// Saved-for-later lines don't count, and digital products never enter the cart.

async function productLimit(): Promise<number | null> {
  return (await getBusinessValues()).maxCartProducts || null
}

/** The limit when bringing this product into the cart would pass it, else null. */
export async function cartFullFor(userId: string, productId: string): Promise<number | null> {
  const max = await productLimit()
  if (!max) return null
  const row = await queryOne<{ n: number; held: boolean }>(
    `SELECT count(DISTINCT ci.product_id)::int AS n, COALESCE(bool_or(ci.product_id = $2), FALSE) AS held
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = $1 AND COALESCE(ci.saved_for_later, FALSE) = FALSE AND NOT COALESCE(p.is_digital, FALSE)`,
    [userId, productId]
  )
  return row && !row.held && row.n >= max ? max : null
}

/** Checkout's refusal, in English like the stock checks, when the cart holds too many different products. */
export async function cartLimitError(lines: { product_id: string }[]): Promise<string | null> {
  const max = await productLimit()
  if (!max || new Set(lines.map(l => l.product_id)).size <= max) return null
  return `Your cart can hold at most ${max} different products. Remove some to continue.`
}

export interface CartFit {
  max: number | null
  total: number
  fit: number
  /** Product ids that don't fit, in line order; callers skip them. */
  skip: Set<string>
  /** Their names, for the message. */
  names: string[]
}

/** For bulk refills (reorder, restore-to-cart): which of these products still fit under the limit, in order. */
export async function fitToCart(userId: string, lines: { product_id: string }[]): Promise<CartFit> {
  const ids = [...new Set(lines.map(l => l.product_id))]
  const max = await productLimit()
  const none: CartFit = { max: null, total: ids.length, fit: ids.length, skip: new Set(), names: [] }
  if (!max || ids.length === 0) return none
  const held = await queryMany<{ product_id: string }>(
    `SELECT DISTINCT ci.product_id FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.user_id = $1 AND COALESCE(ci.saved_for_later, FALSE) = FALSE AND NOT COALESCE(p.is_digital, FALSE)`,
    [userId]
  )
  const have = new Set(held.map(r => r.product_id))
  let room = Math.max(0, max - have.size)
  const skip = new Set<string>()
  for (const id of ids) {
    if (have.has(id)) continue
    if (room > 0) room--
    else skip.add(id)
  }
  if (skip.size === 0) return { ...none, max }
  const rows = await queryMany<{ id: string; name: string }>('SELECT id, name FROM products WHERE id = ANY($1::uuid[])', [[...skip]])
  const byId = new Map(rows.map(r => [r.id, r.name]))
  return { max, total: ids.length, fit: ids.length - skip.size, skip, names: [...skip].map(id => byId.get(id) ?? id) }
}
