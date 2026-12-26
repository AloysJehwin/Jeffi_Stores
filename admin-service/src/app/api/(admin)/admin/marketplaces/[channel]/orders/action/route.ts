import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { ordersActionPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** Accept, reject (with a reason), pack, ship or mark ready to dispatch, one order or many. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'orders')
  if (gate instanceof NextResponse) return gate
  return ordersActionPost(request, gate.channel, gate.admin)
}
