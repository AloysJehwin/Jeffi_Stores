import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { stockGet, stockPush, stockSettingsPut } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return stockGet(gate.channel)
}

/** Push now. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return stockPush(gate.channel, gate.admin)
}

/** The safety buffer. */
export async function PUT(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return stockSettingsPut(request, gate.channel, gate.admin)
}
