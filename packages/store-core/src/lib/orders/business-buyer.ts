import type { PoolClient } from 'pg'
import { isGstin } from '@jeffi/gst'
import { INDIA_REGION } from '@/lib/region/store-region'

/**
 * Puts a business buyer's tax ID on the order they just placed, as a quotation does: the invoice, the GST returns, the
 * lists and the exports read it there, and it stays what it was that day. Part of the order's transaction.
 * An Indian order takes only what is written as a GSTIN: with one on it, it is a B2B sale (rule 46 of the CGST Rules).
 * Abroad one too long for the column stays with the account, where the invoice and the exports find it.
 */
export async function recordBuyerTaxId(
  client: Pick<PoolClient, 'query'>,
  orderId: string,
  buyer: { user_type?: string | null },
  storeCountry: string
): Promise<void> {
  if (buyer.user_type !== 'business') return
  if (storeCountry === INDIA_REGION.country) {
    const { rows } = await client.query<{ gst_number: string }>(
      `SELECT bp.gst_number FROM orders o JOIN business_profiles bp ON bp.user_id = o.user_id WHERE o.id = $1`,
      [orderId]
    )
    const typed = rows[0]?.gst_number ?? ''
    if (isGstin(typed)) await client.query(`UPDATE orders SET buyer_gstin = $2 WHERE id = $1`, [orderId, typed.trim().toUpperCase()])
    return
  }
  await client.query(
    `UPDATE orders o SET buyer_gstin = btrim(bp.gst_number)
       FROM business_profiles bp
      WHERE o.id = $1 AND bp.user_id = o.user_id AND length(btrim(bp.gst_number)) BETWEEN 1 AND 20`,
    [orderId]
  )
}
