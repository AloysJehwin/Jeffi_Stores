import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { actorOf, channelError, readJson, withPlan } from '@/lib/channels/route'
import { withTransaction } from '@/lib/shared/db'
import { finishJsonDraft } from '@/lib/admin/json-drafts'
import { MadsCampaignSpecSchema } from '@/lib/meta-ads/campaign-spec'
import { createMetaCampaign, loadWizardBootstrap } from '@/lib/meta-ads/campaigns'
import { MADS_CAMPAIGN_DRAFTS } from '@/lib/meta-ads/campaign-drafts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

const gate = async (request: NextRequest) =>
  withPlan(await requireAdminScope(request, 'meta_ads_campaigns:write'), 'meta_ads_campaigns:write', 'Managing Meta Ads')

// GET: what the new-campaign wizard needs (ad account, pixel, Page, catalogue, product sets).
export async function GET(request: NextRequest) {
  const admin = await gate(request)
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await loadWizardBootstrap())
  } catch (e) {
    return channelError(e, 'Connect Meta Ads first.')
  }
}

// POST { spec, preview, draft_id }: check with Meta, or create the campaign, ad set, creative and ad, all paused.
export async function POST(request: NextRequest) {
  const admin = await gate(request)
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const parsed = MadsCampaignSpecSchema.safeParse(body?.spec)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid campaign' }, { status: 400 })
  const preview = body?.preview === true
  try {
    const out = await createMetaCampaign(parsed.data, actorOf(admin), preview)
    if (out.ok && !preview && body?.draft_id) {
      await withTransaction(c => finishJsonDraft(c, MADS_CAMPAIGN_DRAFTS, admin, body.draft_id)).catch(err =>
        console.error('[meta-ads] campaign draft cleanup failed', err)
      )
    }
    return NextResponse.json(out, { status: out.ok || out.preview ? 200 : 400 })
  } catch (e) {
    return channelError(e, 'Connect Meta Ads first.')
  }
}
