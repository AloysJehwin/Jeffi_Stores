import type { PoolClient } from 'pg'
import { withTransaction } from '@jeffi/tenancy'
import { checkLineStock, deductOrderStock, InsufficientStockError, readAvailableStock } from './inventory-deduct'
import { getFeatureFlags } from './site-controls'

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

// The store's startProcessing.* sentences (admin.api), which this service doesn't translate.
const SERIALS_NOT_TAKEN =
  'This order has products with serial numbers that never left the stock. Set it back to “Confirmed” with “Override status”, then to “Processing”, and pick the numbers that leave.'
const notEnough = (items: string) => `There is not enough stock for this order: ${items}. Add the stock first, then ship the order.`

/**
 * An order on processing whose goods never left the stock takes them before it gets its invoice, as shipping it does
 * (store-core's takeMissingStock, lib/orders/placement.ts). The sentence that stops it, or null.
 */
export async function takeMissingStock(orderId: string): Promise<string | null> {
  if (!(await getFeatureFlags()).inventoryValidationEnabled) return null
  try {
    return await withTransaction(async client => {
      const o = (await client.query(`SELECT status, source FROM orders WHERE id = $1 FOR UPDATE`, [orderId])).rows[0]
      if (o?.status !== 'processing' || ['amazon', 'flipkart', 'myntra', 'ajio', 'jiomart', 'ebay'].includes(o.source)) return null
      const { rows } = await client.query(
        `SELECT oi.product_id, oi.variant_id, oi.sub_variant_id, oi.product_name, oi.variant_name, oi.sub_variant_name, oi.quantity, oi.buy_unit,
                oi.sold_unit, oi.sold_unit_factor, oi.base_quantity, p.serialized
           FROM order_items oi JOIN products p ON p.id = oi.product_id
          WHERE oi.order_id = $1 AND oi.is_digital IS NOT TRUE
            AND NOT EXISTS (SELECT 1 FROM inventory_transactions it
                             WHERE it.reference_type = 'order' AND it.reference_id = oi.order_id AND it.transaction_type = 'sale')`,
        [orderId]
      )
      if (rows.some((r: { serialized: boolean }) => r.serialized)) return SERIALS_NOT_TAKEN
      const short = await checkLineStock(client, rows)
      if (short.length) return notEnough(short.map(s => `${s.label} (${s.available_base}/${s.required_base})`).join(', '))
      await deductOrderStock(orderId, {}, client)
      return null
    })
  } catch (err) {
    if (!(err instanceof InsufficientStockError)) throw err
    return notEnough(err.message)
  }
}
