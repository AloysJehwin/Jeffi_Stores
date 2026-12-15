import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { EcomMetaCampaignSchema, createEcomMetaCampaign, ecomMetaBuilderBootstrap } from '@controller/lib/marketing/meta-ads/campaigns'
import { clearEcomMetaReportCache } from '@controller/lib/marketing/meta-ads/report'
import { actorOf, invalid, metaAdsError } from '@controller/lib/marketing/meta-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// What the campaign builder starts from: the ecom link base, brand, currency, connected Page and default location.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await ecomMetaBuilderBootstrap())
  } catch (e) {
    return metaAdsError(e)
  }
}

// Check (mode: preview) or create an Engagement / Traffic campaign, always paused. In validate mode "create" is only
// validated by Meta and logged; nothing is created.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = EcomMetaCampaignSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const preview = parsed.data.mode === 'preview'
    const outcome = await createEcomMetaCampaign(parsed.data.spec, actorOf(me), preview)
    const validated = !!(outcome as { validated?: boolean }).validated
    const created = !preview && outcome.ok && !validated
    if (created) clearEcomMetaReportCache()
    return NextResponse.json({ ...outcome, created, validated })
  } catch (e) {
    return metaAdsError(e)
  }
}
