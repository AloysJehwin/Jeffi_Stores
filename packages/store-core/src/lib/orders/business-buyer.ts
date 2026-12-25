import type { PoolClient } from 'pg'
import { INDIA_REGION } from '@/lib/region/store-region'

/**
 * Puts a business buyer's tax ID on the order they just placed in a store abroad, as a quotation puts the GSTIN on an
 * Indian one: the lists and exports read it there, and it stays what it was that day. Part of the order's transaction.
 * One too long for the column stays with the account, where the invoice and the exports find it.
 */
export async function recordBuyerTaxId(
  client: Pick<PoolClient, 'query'>,
  orderId: string,
  buyer: { user_type?: string | null },
  storeCountry: string
): Promise<void> {
  if (storeCountry === INDIA_REGION.country || buyer.user_type !== 'business') return
  await client.query(
    `UPDATE orders o SET buyer_gstin = btrim(bp.gst_number)
       FROM business_profiles bp
      WHERE o.id = $1 AND bp.user_id = o.user_id AND length(btrim(bp.gst_number)) BETWEEN 1 AND 20`,
    [orderId]
  )
}
