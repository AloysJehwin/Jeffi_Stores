import type { PoolClient } from 'pg'
import { readAvailableStock } from './inventory-deduct'

export { bookStockCorrection, piecesOnLines, stockCorrectionRefusal } from './stock-correction'

/** Pieces a line of this invoice may use: those on hand plus those the invoice already holds of that product, option and
 *  sub-option (for a correction draft, those its invoice holds). */
export async function availableToInvoice(
  client: Pick<PoolClient, 'query'>,
  orderId: string,
  line: { product_id: string; variant_id?: string | null; sub_variant_id?: string | null }
): Promise<number> {
  const held = await client.query(
    `SELECT COALESCE(-SUM(it.quantity_change), 0) AS held
       FROM orders o
       JOIN inventory_transactions it ON it.reference_type = 'order' AND it.reference_id = COALESCE(o.draft_of_id, o.id)
      WHERE o.id = $1 AND it.transaction_type IN ('sale', 'return') AND it.product_id = $2
        AND it.variant_id IS NOT DISTINCT FROM $3::uuid AND it.sub_variant_id IS NOT DISTINCT FROM $4::uuid`,
    [orderId, line.product_id, line.variant_id || null, line.sub_variant_id || null]
  )
  return (await readAvailableStock(client, line)) + Math.max(0, parseFloat(held.rows[0]?.held) || 0)
}
