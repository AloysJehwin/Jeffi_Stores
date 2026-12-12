import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { disconnectGoogle } from '@/lib/team-hub/google-account'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ ok: true, ...(await disconnectGoogle(admin.adminId)) })
  } catch (err) {
    return teamError(err, 'team-hub google disconnect')
  }
}
