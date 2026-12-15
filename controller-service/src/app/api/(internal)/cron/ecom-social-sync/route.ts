import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { hasSocialAccounts, refreshSocialInsights, syncSocialInbox } from '@/lib/social/jobs'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// Platform job: ecom's comments and reviews into its inbox, and its posts' metrics (the stores' social_inbox and
// social_insights jobs, for ecom's own accounts).
export async function GET(req: NextRequest) {
  return channelCron(
    req,
    async () => ((await hasSocialAccounts(ECOM_SOCIAL_OWNER)) ? null : 'not_connected'),
    async () => ({ inbox: await syncSocialInbox(ECOM_SOCIAL_OWNER), insights: await refreshSocialInsights(ECOM_SOCIAL_OWNER) })
  )
}
