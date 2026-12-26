import { after, NextResponse, type NextRequest } from 'next/server'
import { runWithAuditActor } from '@/lib/auth/audit-context'
import { offeredIn } from '@/lib/marketplace/channels'
import { sharedSpec } from '@/lib/marketplace/channel-gate'
import { handleMarketplacePush } from '@/lib/marketplace/push-handler'
import type { MarketplaceChannel } from '@/lib/marketplace/types'

export const dynamic = 'force-dynamic'

/** Pushes of a channel without a webhook of its own; the store is the Host. Stored, answered, then worked on. */
export async function POST(request: NextRequest, route: { params: Promise<{ channel: string }> }) {
  const spec = sharedSpec((await route.params).channel)
  if (!spec) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const channel = spec.id as MarketplaceChannel
  return runWithAuditActor(channel, () =>
    handleMarketplacePush(channel, request, { offered: india => offeredIn(spec, india), later: job => after(job) })
  )
}
