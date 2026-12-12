import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { addMembers, removeMember } from '@/lib/team-hub/channels'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Add = z.object({ adminIds: z.array(z.string().uuid()).min(1).max(200) })

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const body = await parseBody(request, Add)
  if (!body.ok) return body.res
  try {
    await addMembers(id, admin.adminId, body.data.adminIds)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub members')
  }
}

// ?adminId= removes that member (owners), or leaves the group when it is the caller.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  // No adminId: the caller leaves the channel.
  const named = request.nextUrl.searchParams.get('adminId')
  const target = named ? z.string().uuid().safeParse(named) : { success: true as const, data: admin.adminId }
  if (!target.success) return NextResponse.json({ error: 'Invalid member' }, { status: 400 })
  try {
    await removeMember(id, admin.adminId, target.data)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub members')
  }
}
