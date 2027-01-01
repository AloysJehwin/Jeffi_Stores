import type { PoolClient } from 'pg'

type Db = Pick<PoolClient, 'query'>

/** Saves which options the store makes itself, from the form's rows by SKU. A row that says nothing keeps what is stored. */
export async function saveOptionsMadeByUs(db: Db, productId: string, rows: { sku: string; made_by_us?: unknown }[]): Promise<void> {
  const said = rows.filter(r => typeof r.made_by_us === 'boolean')
  if (!said.length) return
  await db.query(
    `UPDATE product_variants v SET made_by_us = m.made, updated_at = NOW()
       FROM unnest($2::text[], $3::boolean[]) AS m(sku, made)
      WHERE v.product_id = $1 AND v.sku = m.sku AND v.made_by_us IS DISTINCT FROM m.made`,
    [productId, said.map(r => r.sku), said.map(r => r.made_by_us)]
  )
}
