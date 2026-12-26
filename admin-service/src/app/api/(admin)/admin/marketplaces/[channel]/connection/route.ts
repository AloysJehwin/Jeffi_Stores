import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { connectionDelete, connectionGet, connectionPost } from '@/lib/marketplace/connection-route'

export const dynamic = 'force-dynamic'

/** Connection status; credential values and the push token are never returned here. */
export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return connectionGet(gate.channel)
}

/** Save + test, or ?action=test | rotate-token | test-order. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return connectionPost(request, gate.channel, gate.admin)
}

export async function DELETE(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return connectionDelete(gate.channel, gate.admin)
}
