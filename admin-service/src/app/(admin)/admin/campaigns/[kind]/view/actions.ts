'use server'

import { redirect } from 'next/navigation'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { query, queryOne } from '@/lib/shared/db'
import { draftEditUrl, tryAcquireForAction } from '@/lib/admin/draft-locks'
import { requireActionScope } from '@/lib/auth/action-scope'
import { CAMPAIGN_DRAFT_FIELDS_SQL } from '@/lib/campaigns/draft-fields'

// Create (or reuse) an edit-draft for the campaign kind, then redirect to /edit.
// Mirrors startCouponDraft / startBrandDraft. The edit page's own guard sends
// users back here when no draft exists, so this is the single entry to editing.
// Fields selected mirror the editor form shape (CampaignDetailClient) so a brand-new
// draft already carries the live values when the admin lands on /edit.
export async function startCampaignDraft(kind: string, formData: FormData) {
  await requireActionScope('campaigns:write')
  const back = (formData.get('_back') as string | null) || null
  await query(
    `INSERT INTO campaign_drafts (kind, fields, updated_at)
     SELECT c.kind,
       ${CAMPAIGN_DRAFT_FIELDS_SQL},
       now()
     FROM campaigns c WHERE c.kind = $1
     ON CONFLICT (kind) DO UPDATE
       SET fields = EXCLUDED.fields, updated_at = now()
       WHERE campaign_drafts.fields = '{}'::jsonb`,
    [kind]
  )
  const row = await queryOne<{ campaign_id: string }>(`SELECT campaign_id FROM campaign_drafts WHERE kind = $1`, [kind])
  // Someone else's draft opens read-only (the seed above never overwrites a started draft).
  const mine = row ? await tryAcquireForAction('campaign', row.campaign_id) : true
  const host = await getHost()
  redirect(ap(draftEditUrl(`/admin/campaigns/${kind}/edit`, back, mine), host))
}
