import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { disconnectGoogle } from '@controller/lib/team-hub'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  try {
    return NextResponse.json({ ok: true, ...(await disconnectGoogle(me.userId)) })
  } catch (err) {
    return teamError(err, 'team-hub google disconnect')
  }
}
