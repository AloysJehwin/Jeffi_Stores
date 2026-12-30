import { queryOne } from '@/lib/shared/db'
import { cleanGtin, validGtin } from '@/lib/channel-standard/gtin'
import { gtinPrefix } from './rules'
import { IS_UNIT, TABLE } from './units'
import { saveGtin, trustPrefix } from './writes'
import { BarcodeError, type UnitLevel } from './types'

/** The packer scanned a pack the system did not know: its code goes to the unit of an open line of this session. */
export async function saveScannedBarcode(sessionId: string, itemId: string, code: string, by: string | null): Promise<{ level: UnitLevel; unitId: string }> {
  if (!validGtin(code)) throw new BarcodeError('That is not a valid barcode.')
  const gtin = cleanGtin(code)
  const line = await queryOne(
    `SELECT oi.product_id, oi.variant_id, oi.sub_variant_id, p.brand_id
       FROM pack_sessions s JOIN order_items oi ON oi.order_id = s.order_id LEFT JOIN products p ON p.id = oi.product_id
      WHERE s.id = $1 AND oi.id = $2`,
    [sessionId, itemId]
  )
  if (!line) throw new BarcodeError('That line is not in this packing session.', 404)
  const level: UnitLevel = line.sub_variant_id ? 'sub_variant' : line.variant_id ? 'variant' : 'product'
  const unitId = line.sub_variant_id ?? line.variant_id ?? line.product_id
  if (!unitId) throw new BarcodeError('That line has no product.', 409)
  const row = await queryOne(`SELECT gtin FROM ${TABLE[level]} WHERE id = $1 AND ${IS_UNIT[level]}`, [unitId])
  if (!row) throw new BarcodeError('That line is a family of several units; the barcode belongs to one of them.', 409)
  if (row.gtin) throw new BarcodeError('That unit already has a barcode.', 409)
  const held = await queryOne(
    `SELECT 1 AS x FROM (SELECT gtin FROM products UNION ALL SELECT gtin FROM product_variants UNION ALL SELECT gtin FROM product_sub_variants) g WHERE g.gtin = $1 LIMIT 1`,
    [gtin]
  )
  if (held) throw new BarcodeError('Another product already has that barcode.', 409)
  if (!(await saveGtin(level, unitId, gtin, 'scan', 'exact'))) throw new BarcodeError('That unit already has a barcode.', 409)
  const prefix = gtinPrefix(gtin)
  if (prefix && line.brand_id) await trustPrefix(line.brand_id, prefix, 'scan', by)
  return { level, unitId }
}
