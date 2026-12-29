import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard } from '@controller/lib/ecom-campaigns/api'
import { cleanCampaign, createCampaign, listCampaigns } from '@controller/lib/ecom-campaigns/campaigns'

export const dynamic = 'force-dynamic'

// GET → { campaigns, brought } with their results; what all of them brought. POST { name, kind, segment_id, steps, start_at?, quiet_start, quiet_end, rate_per_minute, require_consent } → { campaign } (a draft).
export async function GET(req: NextRequest) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json(await listCampaigns())
  } catch (e) {
    return failure(e, 'list campaigns')
  }
}

export async function POST(req: NextRequest) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const campaign = await createCampaign(cleanCampaign(await body(req)), me.userId)
    return NextResponse.json({ campaign }, { status: 201 })
  } catch (e) {
    return failure(e, 'create campaign')
  }
}
