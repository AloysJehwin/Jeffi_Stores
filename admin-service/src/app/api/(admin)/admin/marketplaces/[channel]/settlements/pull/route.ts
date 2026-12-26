import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { settlementsPull } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** The last 45 days of payouts by API, now. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return settlementsPull(gate.channel, gate.admin)
}
