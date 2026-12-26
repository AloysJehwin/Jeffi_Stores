import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { settlementsGet } from '@/lib/marketplace/catalog-routes'

export const dynamic = 'force-dynamic'

/** Payouts and their lines; ?from=&to= (90 days by default). */
export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return settlementsGet(request, gate.channel)
}
