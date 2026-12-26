import { NextRequest, NextResponse } from 'next/server'
import { channelProduct } from '@/lib/channels/product-list'
import { notFound, productsAdmin } from '@/lib/channels/product-route'
import { channelError } from '@/lib/channels/route'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One product of the channel with every option the channel sells: listed or not, its state there and why. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ channel: string; id: string }> }) {
  const { channel, id } = await params
  const who = await productsAdmin(request, channel)
  if (who instanceof NextResponse) return who
  try {
    const found = UUID.test(id) ? await channelProduct(who.channel, id) : null
    return found ? NextResponse.json(found) : notFound()
  } catch (e) {
    return channelError(e)
  }
}
