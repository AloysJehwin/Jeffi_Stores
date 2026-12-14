import { query } from '@/lib/shared/db'
import { IS_UNIT, TABLE } from './units'
import type { GtinConfidence, GtinSource, UnitLevel } from './types'

// Every write goes to the unit's own row, never overwrites and never reaches a parent.

/** Saves the GTIN only while the unit has none. Returns whether it was written. */
export async function saveGtin(level: UnitLevel, id: string, gtin: string, source: GtinSource, confidence: GtinConfidence | null): Promise<boolean> {
  const t = TABLE[level]
  const r = await query(
    `UPDATE ${t} SET gtin = $2, gtin_source = $3, gtin_confidence = $4, gtin_updated_at = now()
      WHERE id = $1 AND (gtin IS NULL OR gtin = '') AND ${IS_UNIT[level]}`,
    [id, gtin, source, confidence]
  )
  return (r.rowCount ?? 0) > 0
}

/** Saves the ASIN only while the unit has none. */
export async function saveAsin(level: UnitLevel, id: string, asin: string, match: 'gtin' | 'part_number'): Promise<boolean> {
  const t = TABLE[level]
  const r = await query(`UPDATE ${t} SET asin = $2, asin_match = $3 WHERE id = $1 AND (asin IS NULL OR asin = '') AND ${IS_UNIT[level]}`, [id, asin, match])
  return (r.rowCount ?? 0) > 0
}

/** A prefix the store trusts for the brand; a decision already made (also a rejection) stays. */
export async function trustPrefix(brandId: string, prefix: string, source: 'brand_sheet' | 'scan' | 'reviewed', by: string | null): Promise<void> {
  await query(
    `INSERT INTO brand_gtin_prefixes (brand_id, prefix, status, source, decided_by) VALUES ($1, $2, 'trusted', $3, $4) ON CONFLICT (brand_id, prefix) DO NOTHING`,
    [brandId, prefix, source, by]
  )
}
