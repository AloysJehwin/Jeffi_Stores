import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { listPins } from '@/lib/team-hub/pins'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    return NextResponse.json({ messages: await listPins(admin.adminId, id) })
  } catch (err) {
    return teamError(err, 'team-hub pins')
  }
}
