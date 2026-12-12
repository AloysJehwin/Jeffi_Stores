import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { markRead } from '@/lib/team-hub/messages'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'team_hub:write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  try {
    await markRead(admin.adminId, id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub read')
  }
}
