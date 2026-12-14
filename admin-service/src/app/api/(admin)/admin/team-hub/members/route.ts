import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listMembers } from '@/lib/team-hub/directory'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  try {
    const members = await listMembers()
    // A review session never sees the staff directory, only itself.
    return NextResponse.json({ members: admin.review ? members.filter(m => m.adminId === admin.adminId) : members, me: admin.adminId })
  } catch (err) {
    return teamError(err, 'team-hub members')
  }
}
