import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { getCurrentTenantId } from '@/lib/tenancy/tenant-context'
import { hasSocialAccounts } from '@/lib/social/jobs'
import { runRecurring } from '@/lib/social/recurring'
import { storeSubject } from '@/lib/social/recurring-subjects'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// Queues the due runs of the store's recurring posts (per tenant, through the fan-out).
export async function GET(req: NextRequest) {
  return channelCron(
    req,
    async () => ((await hasSocialAccounts()) ? null : 'not_connected'),
    () => runRecurring(getCurrentTenantId(), { resolveSubject: storeSubject })
  )
}
