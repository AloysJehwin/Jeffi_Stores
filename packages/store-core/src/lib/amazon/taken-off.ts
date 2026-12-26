import { query, queryMany } from '@/lib/shared/db'
import { loadProductGate } from '@/lib/channels/product-choice'
import { errorText } from '@/lib/channels/sync-run'
import { AMAZON_PUSH_DISABLED, deleteListingsItem } from './client'

// Listings Amazon still has from us of products or options the store doesn't list there (channels/product-choice.ts):
// their stock goes to 0 (stock.ts), nothing reprices them, and on request they are deleted at Amazon.

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export interface TakenOff {
  sku: string
  product_id: string
  variant_id: string | null
  product_type: string | null
  /** Amazon holds the stock and ships it, so its quantity isn't ours to set. */
  fba: boolean
  /** Ours to ship: the listing takes our quantity. */
  mfn: boolean
  pushed_qty: number | null
}

/** Every such listing, or those of some products. */
export async function takenOffAmazon(productIds?: string[]): Promise<TakenOff[]> {
  const gate = await loadProductGate('amazon', productIds)
  if (gate.all) return []
  const rows = await queryMany<TakenOff & { sub_variant_id: string | null; parts: [string, string | null][] | null }>(
    `WITH unit AS (
       SELECT sv.sku, v.product_id, v.id AS variant_id, sv.id AS sub_variant_id FROM product_sub_variants sv JOIN product_variants v ON v.id = sv.variant_id
       UNION ALL SELECT v.sku, v.product_id, v.id, NULL FROM product_variants v
       UNION ALL SELECT p.sku, p.id, NULL, NULL FROM products p
     )
     SELECT DISTINCT ON (l.sku) l.sku, u.product_id::text, u.variant_id::text, u.sub_variant_id::text, l.summaries->0->>'productType' AS product_type,
            COALESCE(l.summaries->0->>'fulfillmentChannel' = 'AMAZON', false) AS fba, COALESCE(l.summaries->0->>'fulfillmentChannel' = 'DEFAULT', false) AS mfn, s.pushed_qty,
            -- What is sold below it: the listing of a whole family is off when all of its options are.
            (SELECT json_agg(json_build_array(v.id, sv.id)) FROM product_variants v LEFT JOIN product_sub_variants sv ON sv.variant_id = v.id AND COALESCE(sv.is_active, true)
              WHERE u.sub_variant_id IS NULL AND v.product_id = u.product_id AND (u.variant_id IS NULL OR v.id = u.variant_id) AND COALESCE(v.is_active, true)) AS parts
       FROM amazon_listing_status l
       JOIN unit u ON u.sku = l.sku
       LEFT JOIN amazon_inventory_state s ON s.sku = l.sku
      WHERE $1::uuid[] IS NULL OR u.product_id = ANY($1::uuid[])
      ORDER BY l.sku, u.sub_variant_id NULLS LAST, u.variant_id NULLS LAST`,
    [productIds ?? null]
  )
  return rows.filter(r => (r.parts?.length ? !r.parts.some(([v, s]) => gate.allows(r.product_id, v, s)) : !gate.allows(r.product_id, r.variant_id, r.sub_variant_id)))
}

/** Listings that can still be bought from us although the store took them off. */
export async function stillOnSale(): Promise<TakenOff[]> {
  if (AMAZON_PUSH_DISABLED) return []
  return (await takenOffAmazon()).filter(r => r.mfn && r.product_type && r.pushed_qty !== 0)
}

/** Deletes at Amazon what the store took off there. What Amazon stores and ships stays: deleting it would strand that stock. */
export async function deleteTakenOff(productIds: string[]): Promise<{ deleted: number; fba: number; errors: { sku: string; error: string }[] }> {
  const rows = productIds.length ? await takenOffAmazon(productIds) : []
  const out = { deleted: 0, fba: rows.filter(r => r.fba).length, errors: [] as { sku: string; error: string }[] }
  if (AMAZON_PUSH_DISABLED) return out
  // Options before the listing that holds them together.
  const own = rows.filter(r => !r.fba).sort((a, b) => Number(!a.variant_id) - Number(!b.variant_id))
  for (const r of own) {
    try {
      for (let attempt = 1; ; attempt++) {
        try {
          await deleteListingsItem(r.sku)
          break
        } catch (e) {
          if ((e as { status?: number })?.status !== 429 || attempt > 3) throw e
          await sleep(1000 * 2 ** attempt)
        }
      }
      await query(`DELETE FROM amazon_listing_status WHERE sku = $1`, [r.sku])
      await query(`DELETE FROM amazon_inventory_state WHERE sku = $1`, [r.sku])
      out.deleted++
    } catch (e) {
      out.errors.push({ sku: r.sku, error: errorText(e) })
    }
  }
  return out
}
