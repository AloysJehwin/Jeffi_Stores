import { jsonDraftItem } from '@/lib/admin/json-drafts'
import { MADS_CAMPAIGN_DRAFTS } from '@/lib/meta-ads/campaign-drafts'

export const dynamic = 'force-dynamic'

// gate: jsonDraft* call requireAdminScope with MADS_CAMPAIGN_DRAFTS' readScope (GET) and writeScope (the rest).
const r = jsonDraftItem(MADS_CAMPAIGN_DRAFTS)
export const GET = r.GET
export const PATCH = r.PATCH
export const DELETE = r.DELETE
