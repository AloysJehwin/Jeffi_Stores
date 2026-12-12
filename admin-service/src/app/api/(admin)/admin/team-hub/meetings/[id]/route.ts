import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { cancelMeeting, updateMeeting } from '@/lib/team-hub/meetings'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Patch = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
})

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await parseBody(request, Patch)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ meeting: await updateMeeting(admin.adminId, id, body.data) })
  } catch (err) {
    return teamError(err, 'team-hub meeting')
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    await cancelMeeting(admin.adminId, id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub meeting')
  }
}
