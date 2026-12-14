import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import { loadChannelContext } from '@/lib/channel-standard/load'
import { previewProduct } from '@/lib/channel-standard/report'
import { STANDARD_CHANNELS, isStandardChannel } from '@/lib/channel-standard/types'

export const dynamic = 'force-dynamic'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The saved product checked against each marketplace's standard (product form, Channels tab), with the store's
 * business name and address. ?channel= narrows it. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'products:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const only = request.nextUrl.searchParams.get('channel')
  const channels = only ? (isStandardChannel(only) ? [only] : []) : STANDARD_CHANNELS
  if (!channels.length) return NextResponse.json({ error: 'Unknown channel' }, { status: 400 })
  try {
    const results = await Promise.all(
      channels.map(async channel => {
        const preview = await previewProduct(channel, id, await loadChannelContext(channel))
        return preview && { channel, ...preview }
      })
    )
    if (results.some(r => !r)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    // The store's own name and address, offered as a deliberate fill for maker / packer (never applied silently).
    const b = await getBusinessValues().catch(() => null)
    const business = b && (b.sellerName || b.sellerAddress) ? { name: b.sellerName || null, address: b.sellerAddress || null } : null
    return NextResponse.json({ channels: results, business })
  } catch (e) {
    console.error('[channel-check] failed', e)
    return NextResponse.json({ error: 'Could not check the product' }, { status: 500 })
  }
}
