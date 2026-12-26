import { NextRequest, NextResponse } from 'next/server'
import { productsSummary } from '@/lib/channels/product-list'
import { productsAdmin } from '@/lib/channels/product-route'
import { channelReach } from '@/lib/channels/product-send'
import { channelError } from '@/lib/channels/route'

export const dynamic = 'force-dynamic'

/** The numbers above the channel's products, the rule for new ones, and what can be done there from here. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ channel: string }> }) {
  const who = await productsAdmin(request, (await params).channel)
  if (who instanceof NextResponse) return who
  try {
    const [summary, reach] = await Promise.all([productsSummary(who.channel), channelReach(who.channel)])
    return NextResponse.json({ ...summary, ...reach })
  } catch (e) {
    return channelError(e)
  }
}
