import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { sseStream } from '@/lib/shared/sse'
import { subscribeTeamEvents, touchMember } from '@controller/lib/team-hub'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The member's Team hub stream: `{ kind: 'team', ...event }` frames from their own pub/sub channel. Being connected is their presence beat.
export async function GET(request: NextRequest) {
  const me = await requireController(request, 'collab:read')
  if (me instanceof NextResponse) return me
  const beat = () => void touchMember(me.userId).catch(() => {})
  return sseStream(
    request,
    async send => {
      const off = await subscribeTeamEvents(me.userId, ev => send({ kind: 'team', ...ev }))
      beat()
      return off
    },
    { onTick: beat, tickMs: 20_000 }
  )
}
