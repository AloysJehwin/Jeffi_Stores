import { jsonDraftCollection } from '@/lib/admin/json-drafts'
import { MADS_CAMPAIGN_DRAFTS } from '@/lib/meta-ads/campaign-drafts'

export const dynamic = 'force-dynamic'

// gate: jsonDraft* call requireAdminScope with MADS_CAMPAIGN_DRAFTS' readScope (GET) and writeScope (the rest).
// GET — every unfinished new Meta campaign; POST { title?, fields } — start one (its creator holds the lock).
const r = jsonDraftCollection(MADS_CAMPAIGN_DRAFTS)
export const GET = r.GET
export const POST = r.POST
