import { NextRequest } from 'next/server'
import { channelCron } from '@/lib/channels/route'
import { runTick } from '@admin/app/api/(admin)/admin/controls/jobs'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

// Every minute: the store's Controls job that waits (queued, or stalled since a restart) goes on from its last slice.
export async function GET(req: NextRequest) {
  return channelCron(
    req,
    async () => null,
    async () => runTick(50_000)
  )
}
