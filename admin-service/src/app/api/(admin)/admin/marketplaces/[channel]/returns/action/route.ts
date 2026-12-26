import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { returnsActionPost } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** Approve, reject, received, QC passed (restocks once) or QC failed for a return. */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'orders')
  if (gate instanceof NextResponse) return gate
  return returnsActionPost(request, gate.channel, gate.admin)
}
