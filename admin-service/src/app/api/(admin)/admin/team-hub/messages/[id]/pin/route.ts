import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { setPin } from '@/lib/team-hub/pins'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

// Any member of the channel can pin or unpin a message.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    return NextResponse.json(await setPin(admin.adminId, id, true))
  } catch (err) {
    return teamError(err, 'team-hub pins')
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    return NextResponse.json(await setPin(admin.adminId, id, false))
  } catch (err) {
    return teamError(err, 'team-hub pins')
  }
}
