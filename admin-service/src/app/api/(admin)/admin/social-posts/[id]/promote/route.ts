import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { actorOf, channelError, readJson, withPlan } from '@/lib/channels/route'
import { MadsCampaignSpecSchema } from '@/lib/meta-ads/campaign-spec'
import { loadWizardBootstrap } from '@/lib/meta-ads/campaigns'
import { ecomMetaAdsWriteMode, isEcomMetaAds, metaAdsKeyOfSocial, metaAdsOwner } from '@/lib/meta-ads/owner'
import { PromoteError, loadPromotablePost, postEligibility } from '@/lib/meta-ads/post-creative'
import { promotePost } from '@/lib/meta-ads/promotions'
import { socialOwner } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// Social write plus the Meta Ads campaign scope (and its plan, for a store; the controller has no plan).
const gate = async (request: NextRequest) => {
  const admin = await requireAdminScope(request, 'social:write')
  if (admin instanceof NextResponse) return admin
  const ads = await requireAdminScope(request, 'meta_ads_campaigns:write')
  if (ads instanceof NextResponse) return ads
  return admin.controller ? admin : withPlan(admin, 'meta_ads_campaigns:write', 'Managing Meta Ads')
}

type Ctx = { params: Promise<{ id: string }> }

// GET: what the Promote dialog needs (the post, whether Meta allows promoting it, the ad account).
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await gate(request)
  if (admin instanceof NextResponse) return admin
  try {
    const owner = await socialOwner(admin)
    const post = await loadPromotablePost(owner, (await params).id)
    const metaOwner = await metaAdsOwner(admin)
    const [eligibility, boot] = await Promise.all([postEligibility(owner, post), loadWizardBootstrap(metaOwner)])
    return NextResponse.json({
      post: { id: post.id, platform: post.platform, caption: post.caption, imageUrl: post.image_url, permalink: post.permalink, linkUrl: post.link_url },
      eligible: eligibility.eligible,
      reason: eligibility.reason,
      currency: boot.currency,
      adAccountId: boot.adAccountId,
      page: boot.page,
      defaultLocation: boot.defaultLocation,
      writeMode: isEcomMetaAds(metaOwner) ? ecomMetaAdsWriteMode() : 'live',
    })
  } catch (e) {
    if (e instanceof PromoteError) return NextResponse.json({ error: e.message }, { status: e.status })
    return channelError(e, 'Connect Meta Ads first.')
  }
}

// POST { spec, preview }: check with Meta, or create the paused campaign that promotes the post.
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await gate(request)
  if (admin instanceof NextResponse) return admin
  const body = await readJson(request)
  const id = (await params).id
  const spec = { ...(body?.spec ?? {}), creative: { kind: 'post', postId: id, cta: body?.spec?.creative?.cta, link: body?.spec?.creative?.link } }
  const parsed = MadsCampaignSpecSchema.safeParse(spec)
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid campaign' }, { status: 400 })
  const preview = body?.preview === true
  try {
    const out = await promotePost({ socialOwner: await socialOwner(admin), postId: id, spec: body.spec, actor: actorOf(admin), preview })
    return NextResponse.json(out, { status: out.ok || out.preview ? 200 : 400 })
  } catch (e) {
    if (e instanceof PromoteError) return NextResponse.json({ error: e.message }, { status: e.status })
    return channelError(e, 'Connect Meta Ads first.')
  }
}
