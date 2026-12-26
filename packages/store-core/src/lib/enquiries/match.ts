import { buildProductSearchClause, buildProductSearchRank } from '@/lib/catalog/search'
import { queryMany, queryOne } from '@/lib/shared/db'
import { phoneKey } from './parse'

// Who an enquiry is from and what it is about, among the store's own accounts and products. Nothing is created here: a
// buyer without an account stays one.

export interface ProductMatch {
  productId: string
  variantId: string | null
}

const DIGITS = (col: string) => `right(regexp_replace(COALESCE(${col}, ''), '\\D', '', 'g'), 10)`

/** The account with this mail, else with this phone (last ten digits); among several the one that ordered most. */
export async function matchCustomer(e: { email?: string | null; phone?: string | null }): Promise<string | null> {
  const mail = e.email?.trim().toLowerCase() || null
  const key = phoneKey(e.phone ?? null)
  if (!mail && !key) return null
  const r = await queryOne<{ id: string }>(
    `SELECT u.id::text AS id FROM users u
      WHERE u.user_type IN ('customer', 'business') AND u.deleted_at IS NULL AND u.merged_to_user_id IS NULL AND u.is_active IS NOT FALSE
        AND (($1::text IS NOT NULL AND lower(u.email) = $1::text) OR ($2::text IS NOT NULL AND ${DIGITS('u.phone')} = $2::text))
      ORDER BY COALESCE(lower(u.email) = $1::text, false) DESC, (SELECT count(*) FROM orders o WHERE o.user_id = u.id) DESC, u.created_at
      LIMIT 1`,
    [mail, key]
  )
  return r?.id ?? null
}

const LISTED = `NOT COALESCE(p.is_draft, false)`

async function bySkuOrName(text: string): Promise<ProductMatch | null> {
  const r = await queryOne<{ product_id: string; variant_id: string | null }>(
    `SELECT product_id, variant_id FROM (
       SELECT p.id::text AS product_id, NULL::text AS variant_id, CASE WHEN lower(p.sku) = lower($1::text) THEN 0 ELSE 2 END AS tier, p.is_active, p.created_at
         FROM products p WHERE ${LISTED} AND (lower(p.sku) = lower($1::text) OR lower(btrim(p.name)) = lower($1::text))
       UNION ALL
       SELECT p.id::text, pv.id::text, CASE WHEN lower(pv.sku) = lower($1::text) THEN 1 ELSE 3 END, p.is_active AND pv.is_active, pv.created_at
         FROM product_variants pv JOIN products p ON p.id = pv.product_id
        WHERE ${LISTED} AND (lower(pv.sku) = lower($1::text) OR lower(btrim(p.name) || ' ' || btrim(pv.variant_name)) = lower($1::text)
          OR lower(btrim(p.name) || ' - ' || btrim(pv.variant_name)) = lower($1::text))
     ) hit ORDER BY tier, is_active DESC, created_at LIMIT 1`,
    [text]
  )
  return r && { productId: r.product_id, variantId: r.variant_id }
}

const words = (s: string) => [
  ...new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => w.length > 2 || /\d/.test(w)).map(w => (w.length > 3 ? w.replace(/s$/, '') : w))),
]

/** The one product of those found that the text is about: at least two of its words, and most of them, stand in the
 *  product's name, and in no other's as well. "Angle grinder" fits many products and picks none. */
export function clearHit<T extends { name: string; sku: string | null }>(text: string, found: T[]): T | null {
  const asked = words(text)
  const ranked = found
    .map(p => {
      const has = new Set(words(`${p.name} ${p.sku ?? ''}`))
      return { p, share: asked.length ? asked.filter(w => has.has(w)).length / asked.length : 0 }
    })
    .sort((a, b) => b.share - a.share)
  const [best, next] = ranked
  if (!best || best.share < 0.7 || next?.share === best.share) return null
  return asked.length > 1 || found.length === 1 ? best.p : null
}

/** The product a buyer asks for, by its exact SKU or name, else by the admin's product search. */
export async function matchProduct(text: string | null): Promise<ProductMatch | null> {
  const q = text?.replace(/\s+/g, ' ').trim().slice(0, 200)
  if (!q || q.length < 2) return null
  const exact = await bySkuOrName(q)
  if (exact) return exact
  const c = buildProductSearchClause(q, 'p.name', 'p.sku', 'p.search_vector', 1)
  if (c.clause === 'TRUE') return null
  const rk = buildProductSearchRank(q, 'p.name', 'p.search_vector', c.nextIdx, 'p.sku')
  const found = await queryMany<{ id: string; name: string; sku: string | null }>(
    `SELECT p.id::text AS id, p.name, p.sku FROM products p WHERE ${LISTED} AND p.is_active AND ${c.clause} ORDER BY ${rk.rank}, p.name LIMIT 5`,
    [...c.params, ...rk.params]
  )
  const hit = clearHit(q, found)
  return hit && { productId: hit.id, variantId: null }
}
