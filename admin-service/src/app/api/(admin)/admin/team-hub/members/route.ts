import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listMembers } from '@/lib/team-hub/directory'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ members: await listMembers(), me: admin.adminId })
  } catch (err) {
    return teamError(err, 'team-hub members')
  }
}
