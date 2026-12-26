import { NextRequest, NextResponse } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { sharedSpec } from '@/lib/marketplace/channel-gate'
import { marketplaceSyncSkip, runMarketplaceSync } from '@/lib/marketplace/sync'
import type { MarketplaceChannel } from '@/lib/marketplace/types'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// The sync job of a channel without routes of its own (CRON_JOBS has one per channel): orders, listing tasks,
// payouts, stock and alerts.
export async function GET(req: NextRequest, route: { params: Promise<{ channel: string }> }) {
  if (!verifyCronRequest(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const spec = sharedSpec((await route.params).channel)
  if (!spec) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const channel = spec.id as MarketplaceChannel
  return channelCron(req, () => marketplaceSyncSkip(channel), () => runMarketplaceSync(channel))
}
