import { getBusinessValues } from '@/lib/catalog/site-controls'
import { queryOne } from '@/lib/shared/db'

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
