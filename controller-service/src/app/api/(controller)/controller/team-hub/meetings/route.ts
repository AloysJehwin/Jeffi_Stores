import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireController } from '@/lib/controller-auth/gate'
import { googleConfigured } from '@/lib/google/oauth'
import { createMeeting, googleUpcoming, listMeetings, googleStatus } from '@controller/lib/team-hub'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Create = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullish(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  timezone: z.string().max(64).optional(),
  channelId: z.string().uuid().nullish(),
  attendeeAdminIds: z.array(z.string().uuid()).max(100).optional(),
  extraEmails: z.array(z.string().max(254)).max(20).optional(),
  meet: z.boolean().optional(),
})

export async function GET(request: NextRequest) {
  const me = await requireController(request, 'collab:read')
  if (me instanceof NextResponse) return me
  const past = request.nextUrl.searchParams.get('past') === '1'
  try {
    const [meetings, google] = await Promise.all([listMeetings(me.userId, { past }), googleStatus(me.userId)])
    // The member's own Google Calendar, beside the hub's meetings (which Google also holds when synced).
    const calendar = !past && google.calendar ? await googleUpcoming(me.userId) : []
    return NextResponse.json({ meetings, calendar, google, googleConfigured: googleConfigured() })
  } catch (err) {
    return teamError(err, 'team-hub meetings')
  }
}

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const body = await parseBody(request, Create)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ meeting: await createMeeting(me.userId, body.data) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub meetings')
  }
}
