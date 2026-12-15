import { NextRequest, NextResponse } from 'next/server'
import { body, failure, marketingGuard, notFound } from '@controller/lib/ecom-campaigns/api'
import { applyAction, CAMPAIGN_ACTIONS, getCampaign, type CampaignAction } from '@controller/lib/ecom-campaigns/campaigns'
import { readiness } from '@controller/lib/ecom-campaigns/engine'

export const dynamic = 'force-dynamic'

// POST { action: schedule | send_now | pause | resume | cancel | duplicate } → { campaign }. Scheduling or sending is refused (422, { problems }) until the campaign is ready.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await marketingGuard(req, 'write')
  if (me instanceof NextResponse) return me
  try {
    const { id } = await params
    const action = (await body(req)).action as CampaignAction
    if (!CAMPAIGN_ACTIONS.includes(action)) return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
    const c = await getCampaign(id)
    if (!c) return notFound()
    if (action === 'schedule' || action === 'send_now' || action === 'resume') {
      const { problems } = await readiness(c)
      if (problems.length) return NextResponse.json({ error: problems[0], problems }, { status: 422 })
    }
    const campaign = await applyAction(id, action, me.userId)
    return campaign ? NextResponse.json({ campaign }) : notFound()
  } catch (e) {
    return failure(e, 'campaign action')
  }
}
