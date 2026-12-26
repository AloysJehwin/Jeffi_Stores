import { NextRequest, NextResponse } from 'next/server'
import { channelGate, type ChannelRoute } from '@/lib/marketplace/channel-gate'
import { listingsGet, listingsReport, listingsSave } from '@/lib/marketplace/catalog-routes'
import { adminApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

/** Every sellable unit with its listing on the channel. */
export async function GET(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'read')
  if (gate instanceof NextResponse) return gate
  return listingsGet(gate.channel)
}

/** Saves mappings typed in the table. */
export async function PUT(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return listingsSave(request, gate.channel, gate.admin)
}

/** ?action=report: a SKU report upload (preview, or apply=1). */
export async function POST(request: NextRequest, route: ChannelRoute) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  if (request.nextUrl.searchParams.get('action') !== 'report') return NextResponse.json({ error: await adminApi('unknownAction') }, { status: 400 })
  return listingsReport(request, gate.channel, gate.admin)
}
