import { queryMany } from '@/lib/shared/db'
import { PRICE_VARIES_SQL, SOLD_PACK_SQL, SOLD_PRICE_SQL } from '@/lib/queries/shared'

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

type ShopPrice = { price: number | null; price_varies?: boolean; pack?: string | null }

/**
 * The products a merchant's own scenario picked, at the price the shop shows. The scenario's SQL reads products.base_price,
 * which is 0 or out of date where a product has options, and it may read neither sub-options nor selling units.
 */
export async function withShopPrices<T extends { product_id?: string | null; price: number | null }>(rows: T[]): Promise<Array<T & ShopPrice>> {
  const ids = rows.map(r => r.product_id ?? '').filter(id => UUID.test(id))
  if (!ids.length) return rows
  const found = await queryMany<{ id: string } & ShopPrice>(
    `SELECT p.id::text AS id, ${SOLD_PRICE_SQL}::float AS price, ${PRICE_VARIES_SQL} AS price_varies, ${SOLD_PACK_SQL} AS pack
       FROM products p WHERE p.id = ANY($1::uuid[]) AND (p.has_variants OR ${SOLD_PACK_SQL} IS NOT NULL)`,
    [ids]
  ).catch(() => [])
  const shop = new Map((found ?? []).map(r => [r.id, r]))
  return rows.map(r => {
    const p = r.price == null ? undefined : shop.get(r.product_id ?? '')
    return p ? { ...r, price: p.price, price_varies: p.price_varies, pack: p.pack } : r
  })
}
