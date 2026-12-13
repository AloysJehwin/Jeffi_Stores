import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { sendTeamEmail } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Body = z.object({
  to: z.array(z.string().trim().email().max(254)).min(1).max(10),
  subject: z.string().trim().min(1).max(200),
  body: z.string().max(10000).optional(),
  // Attach a digest of this channel's recent messages (the caller must be a member).
  channelId: z.string().uuid().optional(),
})

// Sends from the caller's own Gmail to addresses they typed.
export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const body = await parseBody(request, Body)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ ok: true, ...(await sendTeamEmail(me.userId, body.data)) })
  } catch (err) {
    return teamError(err, 'team-hub email')
  }
}
