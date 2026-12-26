import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { imagesPack } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

/** The zip of photos shaped to the channel's rules for the picked units. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return imagesPack(request, gate.channel, gate.admin)
}
