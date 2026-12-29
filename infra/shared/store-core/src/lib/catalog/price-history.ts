import 'server-only'
import { queryMany, queryOne } from '@/lib/shared/db'
import { parsePriorPrice, type PriorPrice } from './prior-price-shared'

// Admin view of product_price_history: each level's current price and prior price, and the changes that feed them (0 is no price).

export interface PriceHistoryLevel {
  variantId: string | null
  subVariantId: string | null
  variantName: string | null
  subVariantName: string | null
  active: boolean
  price: number
  priceExGst: number | null
  mrp: number | null
  since: string
  prior: PriorPrice | null
}

export interface PriceHistoryChange {
  variantId: string | null
  subVariantId: string | null
  price: number
  priceExGst: number | null
  mrp: number | null
  recordedAt: string
}

export interface PriceHistory {
  hasVariants: boolean
  levels: PriceHistoryLevel[]
  changes: PriceHistoryChange[]
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))
const num = (v: unknown) => (v == null ? null : Number(v))

/** The product's price history, or null when there is no such product. */
export async function getPriceHistory(productId: string): Promise<PriceHistory | null> {
  const product = await queryOne<{ has_variants: boolean }>('SELECT has_variants FROM products WHERE id = $1', [productId])
  if (!product) return null
  const [levels, changes] = await Promise.all([
    queryMany<any>(
      `WITH last AS (
         SELECT DISTINCT ON (variant_id, sub_variant_id) variant_id, sub_variant_id, price, price_ex_gst, mrp, recorded_at
         FROM product_price_history WHERE product_id = $1 AND price > 0
         ORDER BY variant_id, sub_variant_id, recorded_at DESC
       )
       SELECT l.*, pv.variant_name, sv.sub_variant_name,
              (pv.is_active IS NOT FALSE AND sv.is_active IS NOT FALSE) AS active,
              public.product_prior_price($1, l.variant_id, l.sub_variant_id) AS prior
       FROM last l
       LEFT JOIN product_variants pv ON pv.id = l.variant_id
       LEFT JOIN product_sub_variants sv ON sv.id = l.sub_variant_id
       ORDER BY l.variant_id IS NOT NULL, pv.variant_name, l.sub_variant_id IS NOT NULL, sv.sub_variant_name`,
      [productId]
    ),
    // The last 30 days, plus the price each level had when the window opened.
    queryMany<any>(
      `SELECT h.variant_id, h.sub_variant_id, h.price, h.price_ex_gst, h.mrp, h.recorded_at
       FROM product_price_history h
       WHERE h.product_id = $1 AND h.price > 0 AND (h.recorded_at > now() - interval '30 days' OR h.recorded_at = (
         SELECT max(o.recorded_at) FROM product_price_history o
         WHERE o.product_id = $1 AND o.price > 0 AND o.variant_id IS NOT DISTINCT FROM h.variant_id
           AND o.sub_variant_id IS NOT DISTINCT FROM h.sub_variant_id AND o.recorded_at <= now() - interval '30 days'))
       ORDER BY h.recorded_at DESC
       LIMIT 1000`,
      [productId]
    ),
  ])
  return {
    hasVariants: !!product.has_variants,
    levels: levels.map(r => ({
      variantId: r.variant_id,
      subVariantId: r.sub_variant_id,
      variantName: r.variant_name ?? null,
      subVariantName: r.sub_variant_name ?? null,
      active: !!r.active,
      price: Number(r.price),
      priceExGst: num(r.price_ex_gst),
      mrp: num(r.mrp),
      since: iso(r.recorded_at),
      prior: parsePriorPrice(r.prior),
    })),
    changes: changes.map(r => ({
      variantId: r.variant_id,
      subVariantId: r.sub_variant_id,
      price: Number(r.price),
      priceExGst: num(r.price_ex_gst),
      mrp: num(r.mrp),
      recordedAt: iso(r.recorded_at),
    })),
  }
}
