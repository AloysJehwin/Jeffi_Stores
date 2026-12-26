import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { settlementsImport } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** A settlement report: preview with the saved or suggested mapping; commit=1 imports. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return settlementsImport(request, gate.channel, gate.admin)
}
