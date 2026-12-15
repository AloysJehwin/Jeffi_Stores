import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { hasSocialAccounts } from '@/lib/social/jobs'
import { runRecurring } from '@/lib/social/recurring'
import { ECOM_SOCIAL_OWNER } from '@/lib/social/owner'
import { ecomServices, ecomSubject } from '@controller/lib/social/ecom-services'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// Platform job: queues the due runs of ecom's recurring posts (the store fan-out covers stores and the flagship only).
export async function GET(req: NextRequest) {
  return channelCron(
    req,
    async () => ((await hasSocialAccounts(ECOM_SOCIAL_OWNER)) ? null : 'not_connected'),
    async () => runRecurring(ECOM_SOCIAL_OWNER, { resolveSubject: ecomSubject(await ecomServices()) })
  )
}
