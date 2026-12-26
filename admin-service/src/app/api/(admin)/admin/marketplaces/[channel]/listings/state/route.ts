import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { listingStatesGet } from '@/lib/marketplace/files-route'

export const dynamic = 'force-dynamic'

/** Each mapped listing as the marketplace sees it, with what to do. */
export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return listingStatesGet(gate.channel)
}
