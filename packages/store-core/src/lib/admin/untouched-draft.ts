import type { PoolClient } from 'pg'
import { CAMPAIGN_DRAFT_FIELDS_SQL } from '@/lib/campaigns/draft-fields'

type Snapshot = Record<string, any>

// Each kind's draft table, and its session snapshot in the shape of `base`: the live copy the draft started from.
const BRANCHES: Record<string, { table: string; base: (s: Snapshot) => unknown }> = {
  category: { table: 'category_drafts', base: s => s.fields },
  brand: { table: 'brand_drafts', base: s => s.fields },
  coupon: { table: 'coupon_drafts', base: s => s.fields },
  review_form: { table: 'review_form_drafts', base: s => s.fields },
  supplier: { table: 'supplier_drafts', base: s => s.fields },
  offer: { table: 'offer_drafts', base: s => ({ ...s.fields, products: (s.products ?? []).map((id: string) => ({ id })) }) },
  product: { table: 'product_drafts', base: ({ kind: _kind, ...columns }) => columns },
  homepage: { table: 'homepage_draft_branches', base: s => ({ sections: s.sections, hero_slides: s.hero_slides }) },
}

/**
 * "Edit" makes the draft as its page opens. Cancelled while that was still the copy of what is live, it goes: nothing
 * was in it. False for one that was changed before or has a name; the caller puts that back.
 */
export async function dropUntouchedDraft(client: PoolClient, type: string, id: string, snapshot: Snapshot): Promise<boolean> {
  if (type === 'campaign') {
    // One row per campaign, kept empty like a discarded one. It has no base: what is live now counts.
    const r = await client.query(
      `UPDATE campaign_drafts d SET fields = '{}'::jsonb, updated_at = now() FROM campaigns c
        WHERE d.campaign_id = $1 AND c.kind = d.kind AND ${CAMPAIGN_DRAFT_FIELDS_SQL} = $2::jsonb`,
      [id, JSON.stringify(snapshot.fields ?? {})]
    )
    return (r.rowCount ?? 0) > 0
  }
  const branch = BRANCHES[type]
  if (!branch) return false
  const r = await client.query(`DELETE FROM ${branch.table} WHERE id = $1 AND title IS NULL AND base = $2::jsonb`, [
    id,
    JSON.stringify(branch.base(snapshot) ?? null),
  ])
  return (r.rowCount ?? 0) > 0
}
