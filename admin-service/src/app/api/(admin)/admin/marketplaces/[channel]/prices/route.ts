import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { pricesPush } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'

/** Push the store's prices now, to a channel that takes them apart from its listings. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return pricesPush(gate.channel, gate.admin)
}
