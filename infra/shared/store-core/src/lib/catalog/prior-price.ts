import 'server-only'
import type { QueryResultRow } from 'pg'
import { queryMany } from '@/lib/shared/db'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'
import { parsePriorPrice, priorKey, type PriorPrice } from './prior-price-shared'

export type { PriorPrice } from './prior-price-shared'
export { parsePriorPrice, priorAmount, priorKey } from './prior-price-shared'

export interface PriorPriceKey {
  productId: string
  variantId?: string | null
  subVariantId?: string | null
}

// Prices move rarely and the window moves by the day; a short memo spares the repeat reads of a busy page.
const TTL_MS = 2 * 60 * 1000
const memo = new Map<string, { value: PriorPrice | null; expiresAt: number }>()

// A missing table or function (a store DB before the schema release) must not break a page: no prior, no row.
async function rowsOf<T extends QueryResultRow>(sql: string, params: unknown[]): Promise<T[]> {
  try {
    return (await queryMany<T>(sql, params)) ?? []
  } catch {
    return []
  }
}

const keyOf = (tenant: string, k: PriorPriceKey) => `${tenant}:${k.productId}:${k.variantId ?? ''}:${k.subVariantId ?? ''}`

/** Prior prices for these items, in order; null where nothing is recorded yet. */
export async function getPriorPrices(keys: PriorPriceKey[]): Promise<(PriorPrice | null)[]> {
  if (keys.length === 0) return []
  const tenant = getCurrentTenant()?.tenantId ?? 'default'
  const now = Date.now()
  const out: (PriorPrice | null)[] = new Array(keys.length).fill(null)
  const miss: number[] = []
  keys.forEach((k, i) => {
    const hit = memo.get(keyOf(tenant, k))
    if (hit && hit.expiresAt > now) out[i] = hit.value
    else miss.push(i)
  })
  if (miss.length === 0) return out
  const rows = await rowsOf<{ i: number; prior: unknown }>(
    `SELECT k.i::int AS i, public.product_prior_price(k.product_id, k.variant_id, k.sub_variant_id) AS prior
     FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) WITH ORDINALITY AS k(product_id, variant_id, sub_variant_id, i)`,
    [miss.map(i => keys[i].productId), miss.map(i => keys[i].variantId ?? null), miss.map(i => keys[i].subVariantId ?? null)]
  )
  for (const r of rows) {
    const i = miss[Number(r.i) - 1]
    if (i === undefined) continue
    const value = parsePriorPrice(r.prior)
    out[i] = value
    memo.set(keyOf(tenant, keys[i]), { value, expiresAt: now + TTL_MS })
  }
  if (memo.size > 20000) for (const [k, v] of memo) if (v.expiresAt <= now) memo.delete(k)
  return out
}

export async function getPriorPrice(key: PriorPriceKey): Promise<PriorPrice | null> {
  return (await getPriorPrices([key]))[0]
}

/** Sets `prior_prices` (every recorded level, keyed by priorKey()) on each row: one query for the batch. */
export async function attachPriorPrices<T extends { id: string }>(rows: T[]): Promise<(T & { prior_prices: Record<string, PriorPrice> })[]> {
  const ids = [...new Set(rows.map(r => r.id))]
  const found = ids.length
    ? await rowsOf<{ product_id: string; variant_id: string | null; sub_variant_id: string | null; prior: unknown }>(
        `SELECT k.product_id, k.variant_id, k.sub_variant_id, public.product_prior_price(k.product_id, k.variant_id, k.sub_variant_id) AS prior
         FROM (SELECT DISTINCT product_id, variant_id, sub_variant_id FROM product_price_history WHERE product_id = ANY($1::uuid[])) k`,
        [ids]
      )
    : []
  const by = new Map<string, Record<string, PriorPrice>>()
  for (const r of found) {
    const p = parsePriorPrice(r.prior)
    if (!p) continue
    const m = by.get(r.product_id) ?? {}
    m[priorKey(r.variant_id, r.sub_variant_id)] = p
    by.set(r.product_id, m)
  }
  return rows.map(r => Object.assign(r, { prior_prices: by.get(r.id) ?? {} }))
}

const productMemo = new Map<string, { value: Record<string, PriorPrice>; expiresAt: number }>()

/** Every recorded level of one product (itself, its variants and sub-variants), keyed by priorKey(). */
export async function getProductPriorPrices(productId: string): Promise<Record<string, PriorPrice>> {
  const key = `${getCurrentTenant()?.tenantId ?? 'default'}:${productId}`
  const now = Date.now()
  const hit = productMemo.get(key)
  if (hit && hit.expiresAt > now) return hit.value
  const rows = await rowsOf<{ variant_id: string | null; sub_variant_id: string | null; prior: unknown }>(
    `SELECT k.variant_id, k.sub_variant_id, public.product_prior_price($1, k.variant_id, k.sub_variant_id) AS prior
     FROM (SELECT DISTINCT variant_id, sub_variant_id FROM product_price_history WHERE product_id = $1) k`,
    [productId]
  )
  const value: Record<string, PriorPrice> = {}
  for (const r of rows) {
    const p = parsePriorPrice(r.prior)
    if (p) value[priorKey(r.variant_id, r.sub_variant_id)] = p
  }
  productMemo.set(key, { value, expiresAt: now + TTL_MS })
  if (productMemo.size > 5000) for (const [k, v] of productMemo) if (v.expiresAt <= now) productMemo.delete(k)
  return value
}
