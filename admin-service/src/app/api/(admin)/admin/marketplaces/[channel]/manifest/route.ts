import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { manifestPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** The channel's manifest for the ready-to-dispatch shipments. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'orders')
  if (gate instanceof NextResponse) return gate
  return manifestPost(request, gate.channel, gate.admin)
}
