import { NextRequest, NextResponse } from 'next/server'
import { channelGate } from '@/lib/marketplace/channel-gate'
import { orderDocumentGet } from '@/lib/marketplace/orders-route'

export const dynamic = 'force-dynamic'

/** ?kind=label|invoice|manifest: the PDF for one of the channel's orders. */
export async function GET(request: NextRequest, route: { params: Promise<{ channel: string; id: string }> }) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return orderDocumentGet(request, gate.channel, (await route.params).id)
}
