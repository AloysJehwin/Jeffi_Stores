import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { channelFilesGet } from '@/lib/marketplace/files-route'

export const dynamic = 'force-dynamic'

/** The files the channel takes from its portal, each in or out, with its columns. */
export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return channelFilesGet(gate.channel)
}
