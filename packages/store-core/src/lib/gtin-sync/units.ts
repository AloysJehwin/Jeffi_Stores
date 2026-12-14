import { queryMany } from '@/lib/shared/db'
import type { Unit, UnitLevel } from './types'

// Sellable units (B.2): a simple product, a variant with no active sub-variants, a sub-variant.
// A product with active variants and a variant with active sub-variants are families: never a unit.

const UNITS_INNER = `
  SELECT 'product'::text AS level, p.id AS unit_id, p.id AS product_id, NULL::uuid AS variant_id, NULL::uuid AS sub_variant_id,
         p.sku::text AS sku, p.name::text AS product_name, ''::text AS label, p.brand_id, b.name::text AS brand,
         COALESCE(NULLIF(p.mpn, ''), NULLIF(p.brand_part_number, ''))::text AS part, NULLIF(p.gtin, '')::text AS gtin,
         p.gtin_source::text AS gtin_source, NULLIF(p.asin, '')::text AS asin
    FROM products p LEFT JOIN brands b ON b.id = p.brand_id
   WHERE p.is_active IS NOT FALSE
     AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active IS NOT FALSE)
  UNION ALL
  SELECT 'variant', v.id, p.id, v.id, NULL, v.sku::text, p.name::text, COALESCE(v.variant_name, '')::text, p.brand_id, b.name::text,
         NULLIF(v.mpn, '')::text, NULLIF(v.gtin, '')::text, v.gtin_source::text, NULLIF(v.asin, '')::text
    FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN brands b ON b.id = p.brand_id
   WHERE p.is_active IS NOT FALSE AND v.is_active IS NOT FALSE
     AND NOT EXISTS (SELECT 1 FROM product_sub_variants s WHERE s.variant_id = v.id AND s.is_active IS NOT FALSE)
  UNION ALL
  SELECT 'sub_variant', s.id, p.id, v.id, s.id, s.sku::text, p.name::text,
         concat_ws(' / ', NULLIF(v.variant_name, ''), NULLIF(s.sub_variant_name, ''))::text, p.brand_id, b.name::text,
         NULLIF(s.mpn, '')::text, NULLIF(s.gtin, '')::text, s.gtin_source::text, NULLIF(s.asin, '')::text
    FROM product_sub_variants s JOIN product_variants v ON v.id = s.variant_id JOIN products p ON p.id = v.product_id
    LEFT JOIN brands b ON b.id = p.brand_id
   WHERE p.is_active IS NOT FALSE AND v.is_active IS NOT FALSE AND s.is_active IS NOT FALSE`

/** Every unit with its stable key (product id, variant id, sub-variant id). $1 brand id and $2 product id are optional filters. */
export const UNITS_SQL = `
  SELECT u.*, u.product_id::text || ':' || COALESCE(u.variant_id::text, '') || ':' || COALESCE(u.sub_variant_id::text, '') AS ukey
    FROM (${UNITS_INNER}) u
   WHERE ($1::uuid IS NULL OR u.brand_id = $1) AND ($2::uuid IS NULL OR u.product_id = $2)`

export function unitOf(r: any): Unit {
  return {
    key: r.ukey,
    level: r.level,
    unitId: r.unit_id,
    productId: r.product_id,
    variantId: r.variant_id ?? null,
    subVariantId: r.sub_variant_id ?? null,
    sku: r.sku ?? null,
    productName: r.product_name ?? '',
    label: r.label ?? '',
    brandId: r.brand_id ?? null,
    brand: r.brand ?? null,
    part: r.part ?? null,
    gtin: r.gtin ?? null,
    gtinSource: r.gtin_source ?? null,
    asin: r.asin ?? null,
  }
}

/** The next units after a cursor key, in key order. */
export async function fetchUnits(f: { brandId?: string | null; productId?: string | null; after?: string | null; limit: number }): Promise<Unit[]> {
  const rows = await queryMany(
    `SELECT * FROM (${UNITS_SQL}) x WHERE ($3::text IS NULL OR x.ukey COLLATE "C" > $3 COLLATE "C") ORDER BY x.ukey COLLATE "C" LIMIT $4`,
    [f.brandId ?? null, f.productId ?? null, f.after ?? null, f.limit]
  )
  return rows.map(unitOf)
}

export async function countUnits(f: { brandId?: string | null; productId?: string | null }): Promise<number> {
  const rows = await queryMany(`SELECT count(*)::int AS n FROM (${UNITS_SQL}) x`, [f.brandId ?? null, f.productId ?? null])
  return rows[0]?.n ?? 0
}

export const TABLE: Record<UnitLevel, string> = { product: 'products', variant: 'product_variants', sub_variant: 'product_sub_variants' }

/** The level rule in SQL: the row is a sellable unit (no active children), checked at every write. */
export const IS_UNIT: Record<UnitLevel, string> = {
  product: `NOT EXISTS (SELECT 1 FROM product_variants c WHERE c.product_id = products.id AND c.is_active IS NOT FALSE)`,
  variant: `NOT EXISTS (SELECT 1 FROM product_sub_variants c WHERE c.variant_id = product_variants.id AND c.is_active IS NOT FALSE)`,
  sub_variant: `TRUE`,
}
