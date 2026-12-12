import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { getTeamHubOverview } from '@/lib/team-hub/overview'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await getTeamHubOverview(admin.adminId))
  } catch (err) {
    return teamError(err, 'team-hub overview')
  }
}
