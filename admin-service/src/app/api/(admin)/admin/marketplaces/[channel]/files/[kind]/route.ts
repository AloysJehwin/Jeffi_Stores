import { NextRequest, NextResponse } from 'next/server'
import { channelGate } from '@/lib/marketplace/channel-gate'
import { channelFilePost } from '@/lib/marketplace/files-route'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** A file from the channel's portal: preview with the saved or suggested column map; commit=1 reads it in, or fills it. */
export async function POST(request: NextRequest, route: { params: Promise<{ channel: string; kind: string }> }) {
  const gate = await channelGate(request, route, 'write')
  if (gate instanceof NextResponse) return gate
  return channelFilePost(request, gate.channel, (await route.params).kind, gate.admin)
}
