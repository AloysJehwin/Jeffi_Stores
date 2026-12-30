import { query, queryMany, queryOne } from '@/lib/shared/db'
import { cleanGtin } from '@/lib/channel-standard/gtin'
import { gtinPrefix } from './rules'
import { IS_UNIT, TABLE } from './units'
import { saveAsin, saveGtin, trustPrefix } from './writes'
import { BarcodeError, type CandidateInput } from './types'

/** Records a candidate for review; one per unit and ASIN, and a decision already made stays. */
export async function insertCandidate(c: CandidateInput, runId: string | null): Promise<void> {
  await query(
    `INSERT INTO gtin_candidates (unit_level, unit_id, product_id, asin, ean, title, image_url, amazon_brand, amazon_part, score, reason, run_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (unit_level, unit_id, asin) DO NOTHING`,
    [c.unit.level, c.unit.unitId, c.unit.productId, c.hit.asin, c.hit.ean, c.hit.title, c.hit.image, c.hit.brand, c.hit.part ?? c.hit.model, c.score, c.reason, runId]
  )
}

export interface CandidateView {
  id: string
  unitLevel: string
  unitId: string
  asin: string
  ean: string | null
  title: string | null
  imageUrl: string | null
  brand: string | null
  part: string | null
  score: number | null
  reason: string
}

export async function pendingCandidates(productId: string): Promise<CandidateView[]> {
  const rows = await queryMany(
    `SELECT id, unit_level, unit_id, asin, ean, title, image_url, amazon_brand, amazon_part, score, reason
       FROM gtin_candidates WHERE product_id = $1 AND status = 'pending' ORDER BY score DESC NULLS LAST, created_at`,
    [productId]
  )
  return rows.map(r => ({
    id: r.id,
    unitLevel: r.unit_level,
    unitId: r.unit_id,
    asin: r.asin,
    ean: r.ean,
    title: r.title,
    imageUrl: r.image_url,
    brand: r.amazon_brand,
    part: r.amazon_part,
    score: r.score == null ? null : Number(r.score),
    reason: r.reason,
  }))
}

/** Confirm writes the candidate's EAN and ASIN to the unit's own row (only while it has no GTIN) and trusts its prefix. */
export async function decideCandidate(id: string, action: 'confirm' | 'reject', by: string | null): Promise<{ saved: boolean }> {
  const c = await queryOne(`SELECT * FROM gtin_candidates WHERE id = $1`, [id])
  if (!c) throw new BarcodeError('That candidate is gone.', 404)
  if (c.status !== 'pending') throw new BarcodeError('That candidate was already decided.', 409)
  if (action === 'reject') {
    await query(`UPDATE gtin_candidates SET status = 'rejected', decided_by = $2, decided_at = now() WHERE id = $1`, [id, by])
    return { saved: false }
  }
  const level = c.unit_level as 'product' | 'variant' | 'sub_variant'
  const row = await queryOne(`SELECT gtin FROM ${TABLE[level]} WHERE id = $1 AND ${IS_UNIT[level]}`, [c.unit_id])
  if (!row) throw new BarcodeError('That row is no longer a sellable unit.', 409)
  if (row.gtin) throw new BarcodeError('That unit already has a barcode.', 409)
  if (c.ean) {
    await saveGtin(level, c.unit_id, cleanGtin(c.ean), 'amazon', 'reviewed')
    const p = gtinPrefix(c.ean)
    const prod = await queryOne(`SELECT brand_id FROM products WHERE id = $1`, [c.product_id])
    if (p && prod?.brand_id) await trustPrefix(prod.brand_id, p, 'reviewed', by)
  }
  await saveAsin(level, c.unit_id, c.asin, 'part_number')
  await query(`UPDATE gtin_candidates SET status = 'confirmed', decided_by = $2, decided_at = now() WHERE id = $1`, [id, by])
  return { saved: true }
}
