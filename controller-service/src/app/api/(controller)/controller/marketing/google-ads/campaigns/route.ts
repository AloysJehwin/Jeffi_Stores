import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { platformBrandName } from '@/lib/catalog/brand'
import { buildEcomAdsPresets } from '@controller/lib/marketing/google-ads/presets'
import { EcomCreateSchema, createEcomCampaign } from '@controller/lib/marketing/google-ads/campaigns'
import { clearEcomReportCache } from '@controller/lib/marketing/google-ads/report'
import { actorOf, ecomAdsError, invalid } from '@controller/lib/marketing/google-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 120

// What the campaign builder starts from: the ecom presets and links.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'marketing:read')
  if (me instanceof NextResponse) return me
  const origin = ecomOrigin()
  const brand = platformBrandName()
  return NextResponse.json({ origin, brand, presets: buildEcomAdsPresets(origin, brand) })
}

// Validate (mode: preview) or create a Search / Performance Max campaign, always paused. In validate mode "create"
// is only validated by Google and logged; nothing is created.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const parsed = EcomCreateSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const result = await createEcomCampaign(parsed.data, actorOf(me))
    if (result.kind === 'created') clearEcomReportCache()
    return NextResponse.json({ ok: true, ...result })
  } catch (e) {
    return ecomAdsError(e)
  }
}
