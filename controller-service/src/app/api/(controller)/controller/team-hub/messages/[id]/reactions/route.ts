import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { toggleReaction } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Body = z.object({ emoji: z.string().min(1).max(16) })

// Adds the caller's reaction, or takes it back when they already reacted with this emoji.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  const body = await parseBody(request, Body)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ reactions: await toggleReaction(me.userId, id, body.data.emoji) })
  } catch (err) {
    return teamError(err, 'team-hub reactions')
  }
}
