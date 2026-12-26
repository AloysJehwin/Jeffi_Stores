import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { consoleGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** Overview KPIs and queue counts; ?view=orders&bucket= or ?view=returns for the lists. */
export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return consoleGet(request, gate.channel)
}
