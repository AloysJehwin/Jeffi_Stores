import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { exportFill, exportInspect } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** ?action=inspect reads the category sheet's columns; otherwise fills it for the picked units. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const inspect = request.nextUrl.searchParams.get('action') === 'inspect'
  const gate = inspect ? await channelGate(request, route, 'read') : await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return inspect ? exportInspect(request, gate.channel) : exportFill(request, gate.channel, gate.admin)
}
