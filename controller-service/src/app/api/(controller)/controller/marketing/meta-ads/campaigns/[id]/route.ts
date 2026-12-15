import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { EcomMetaActionSchema, ecomMetaCampaignAction } from '@controller/lib/marketing/meta-ads/manage'
import { clearEcomMetaReportCache } from '@controller/lib/marketing/meta-ads/report'
import { actorOf, invalid, metaAdsError } from '@controller/lib/marketing/meta-ads/api'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// Pause, resume, launch, archive a campaign or change its daily budget. Launch and resume name the daily budget the
// member confirmed; the server checks it against Meta before sending. Validate mode only checks and logs.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'marketing:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  if (!/^\d{1,30}$/.test(id)) return NextResponse.json({ error: 'Invalid campaign id' }, { status: 400 })
  const parsed = EcomMetaActionSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return invalid(parsed.error)
  try {
    const outcome = await ecomMetaCampaignAction(id, parsed.data, actorOf(me))
    clearEcomMetaReportCache()
    if (!outcome.ok) return NextResponse.json({ error: outcome.problems.join(' ') || 'The change was rejected', problems: outcome.problems }, { status: 400 })
    return NextResponse.json({ ok: true, validated: !!outcome.validated, summary: outcome.summary })
  } catch (e) {
    return metaAdsError(e)
  }
}
