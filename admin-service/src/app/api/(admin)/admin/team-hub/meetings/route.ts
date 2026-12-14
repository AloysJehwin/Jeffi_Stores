import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { createMeeting, googleUpcoming, listMeetings } from '@/lib/team-hub/meetings'
import { googleStatus } from '@/lib/team-hub/google-account'
import { googleConfigured } from '@/lib/google/oauth'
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
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const past = request.nextUrl.searchParams.get('past') === '1'
  try {
    const [meetings, google] = await Promise.all([listMeetings(admin.adminId, { past }), googleStatus(admin.adminId)])
    // The member's own Google Calendar, beside the hub's meetings (which Google also holds when synced).
    const calendar = !past && google.calendar ? await googleUpcoming(admin.adminId) : []
    return NextResponse.json({ meetings, calendar, google, googleConfigured: googleConfigured() })
  } catch (err) {
    return teamError(err, 'team-hub meetings')
  }
}

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Create)
  if (!body.ok) return body.res
  try {
    // A review session invites only addresses it types: no staff, no conversation.
    const input = admin.review ? { ...body.data, attendeeAdminIds: [], channelId: null } : body.data
    return NextResponse.json({ meeting: await createMeeting(admin.adminId, input) }, { status: 201 })
  } catch (err) {
    return teamError(err, 'team-hub meetings')
  }
}
