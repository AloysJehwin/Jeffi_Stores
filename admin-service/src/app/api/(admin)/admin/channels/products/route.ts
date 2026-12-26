import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { PRODUCT_CHANNELS } from '@/lib/channels/product-channels'
import { channelProduct } from '@/lib/channels/product-list'
import { notFound } from '@/lib/channels/product-route'
import { channelReach } from '@/lib/channels/product-send'
import { channelError } from '@/lib/channels/route'
import { channelProductsEntity } from '@/lib/filters/entities/channel-products'
import { mayRead } from '@/lib/filters/scopes'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The sales channels whose products the caller may see, and what can be done there from here. ?product= adds how that
 * product stands on each (null: it can't be sold on a channel, as a draft or a digital product). */
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'products:read')
  if (admin instanceof NextResponse) return admin
  const id = request.nextUrl.searchParams.get('product')
  if (id && !UUID.test(id)) return notFound()
  try {
    const channels = await Promise.all(
      PRODUCT_CHANNELS.filter(c => mayRead(admin, channelProductsEntity(c))).map(async channel => {
        const [reach, found] = await Promise.all([channelReach(channel), id ? channelProduct(channel, id) : null])
        return { channel, ...reach, product: found?.product ?? null }
      })
    )
    return NextResponse.json({ channels })
  } catch (e) {
    return channelError(e)
  }
}
