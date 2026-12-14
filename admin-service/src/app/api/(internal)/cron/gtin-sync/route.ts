import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { amazonConfigured } from '@/lib/amazon/client'
import { runTick } from '@/lib/gtin-sync/runs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 300

// Every minute: the store's oldest queued barcode run (or a stalled one) is worked on from its cursor.
export async function GET(req: NextRequest) {
  return channelCron(
    req,
    async () => ((await amazonConfigured()) ? null : 'not_connected'),
    async () => runTick()
  )
}
