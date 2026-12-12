import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { listMembers } from '@controller/lib/team-hub'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const me = await requireController(request, 'collab:read')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ members: await listMembers(), me: me.userId })
  } catch (err) {
    return teamError(err, 'team-hub members')
  }
}
