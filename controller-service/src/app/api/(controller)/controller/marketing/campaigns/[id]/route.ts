import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard, notFound } from '@controller/lib/ecom-campaigns/api'
import { CampaignError, cleanCampaign, deleteCampaign, getCampaign, updateCampaign } from '@controller/lib/ecom-campaigns/campaigns'
import { readiness } from '@controller/lib/ecom-campaigns/engine'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

// GET → { campaign, readiness: { problems, blocked } }. PATCH (draft, scheduled or paused only) → { campaign }. DELETE (not while running).
export async function GET(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'read')
  if (me instanceof NextResponse) return me
  try {
    const campaign = await getCampaign((await params).id)
    if (!campaign) return notFound()
    const { problems, blocked } = await readiness(campaign)
    return NextResponse.json({ campaign, readiness: { problems, blocked } })
  } catch (e) {
    return failure(e, 'get campaign')
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    const prev = await getCampaign(id)
    if (!prev) return notFound()
    const campaign = await updateCampaign(id, cleanCampaign(await body(req), prev))
    if (!campaign) throw new CampaignError('Pause the campaign before editing it', 409)
    return NextResponse.json({ campaign })
  } catch (e) {
    return failure(e, 'update campaign')
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const ok = await deleteCampaign((await params).id)
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'Not found, or still sending: pause it first' }, { status: 409 })
  } catch (e) {
    return failure(e, 'delete campaign')
  }
}
