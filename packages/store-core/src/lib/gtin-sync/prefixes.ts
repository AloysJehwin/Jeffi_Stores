import { query, queryMany } from '@/lib/shared/db'
import { BarcodeError } from './types'

export type PrefixStatus = 'trusted' | 'rejected'

/** The decisions for one brand, read once per run tick. */
export async function brandPrefixes(brandId: string): Promise<Map<string, PrefixStatus>> {
  const rows = await queryMany(`SELECT prefix, status FROM brand_gtin_prefixes WHERE brand_id = $1`, [brandId])
  return new Map(rows.map(r => [r.prefix as string, r.status as PrefixStatus]))
}

/** The store's decision for a brand's prefix; nothing is back-filled here (the next apply run saves the EANs). */
export async function decidePrefix(brandId: string, prefix: string, status: PrefixStatus, by: string | null): Promise<void> {
  if (!/^\d{7}$/.test(prefix)) throw new BarcodeError('The prefix is the first 7 digits of the code.')
  if (status !== 'trusted' && status !== 'rejected') throw new BarcodeError('status must be trusted or rejected')
  await query(
    `INSERT INTO brand_gtin_prefixes (brand_id, prefix, status, source, decided_by) VALUES ($1, $2, $3, 'decision', $4)
     ON CONFLICT (brand_id, prefix) DO UPDATE SET status = EXCLUDED.status, source = 'decision', decided_by = EXCLUDED.decided_by, decided_at = now()`,
    [brandId, prefix, status, by]
  )
}
