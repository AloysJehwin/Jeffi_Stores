import { queryMany, queryOne } from '@/lib/shared/db'
import { pendingCandidates, type CandidateView } from './candidates'
import { countUnits, fetchUnits } from './units'
import { matchNow, startRun } from './runs'
import { BarcodeError, type RunRow, type Unit } from './types'

export const INLINE_MAX = 30

export interface Stray {
  level: 'product' | 'variant'
  id: string
  gtin: string
  label: string
  children: number
}
export interface ProductBarcodes {
  units: (Unit & { candidates: CandidateView[] })[]
  strays: Stray[]
}

/** A GTIN sitting on a parent (a product with variants, a variant with sub-variants) names no unit. */
async function strays(productId: string): Promise<Stray[]> {
  const rows = await queryMany(
    `SELECT 'product' AS level, p.id, p.gtin, p.name AS label,
            (SELECT count(*)::int FROM product_variants c WHERE c.product_id = p.id AND c.is_active IS NOT FALSE) AS children
       FROM products p WHERE p.id = $1 AND NULLIF(p.gtin, '') IS NOT NULL
        AND EXISTS (SELECT 1 FROM product_variants c WHERE c.product_id = p.id AND c.is_active IS NOT FALSE)
     UNION ALL
     SELECT 'variant', v.id, v.gtin, COALESCE(v.variant_name, v.sku),
            (SELECT count(*)::int FROM product_sub_variants s WHERE s.variant_id = v.id AND s.is_active IS NOT FALSE)
       FROM product_variants v WHERE v.product_id = $1 AND v.is_active IS NOT FALSE AND NULLIF(v.gtin, '') IS NOT NULL
        AND EXISTS (SELECT 1 FROM product_sub_variants s WHERE s.variant_id = v.id AND s.is_active IS NOT FALSE)`,
    [productId]
  )
  return rows.map(r => ({ level: r.level, id: r.id, gtin: r.gtin, label: r.label ?? '', children: r.children }))
}

export async function productBarcodes(productId: string): Promise<ProductBarcodes> {
  const [units, cands, st] = await Promise.all([fetchUnits({ productId, limit: 2000 }), pendingCandidates(productId), strays(productId)])
  return { units: units.map(u => ({ ...u, candidates: cands.filter(c => c.unitId === u.unitId) })), strays: st }
}

/** Small products are matched now; larger ones are queued as an apply run for this product. */
export async function findOnAmazon(productId: string, by: string | null): Promise<{ inline: true; counts: { safe: number; review: number; notFound: number; errors: number } } | { inline: false; run: RunRow }> {
  if (!(await queryOne(`SELECT 1 FROM products WHERE id = $1`, [productId]))) throw new BarcodeError('Product not found.', 404)
  if ((await countUnits({ productId })) > INLINE_MAX) return { inline: false, run: await startRun({ mode: 'apply', productId, by }) }
  const t = await matchNow(productId)
  const sum = { safe: 0, review: 0, notFound: 0, errors: 0 }
  for (const c of Object.values(t.counts)) {
    sum.safe += c.safe
    sum.review += c.review
    sum.notFound += c.notFound
    sum.errors += c.errors
  }
  return { inline: true, counts: sum }
}

