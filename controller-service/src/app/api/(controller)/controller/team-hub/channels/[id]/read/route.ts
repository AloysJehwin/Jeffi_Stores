import { NextRequest, NextResponse } from 'next/server'
import { requireController } from '@/lib/controller-auth/gate'
import { markRead } from '@controller/lib/team-hub'
import { teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireController(request, 'collab:write')
  if (me instanceof NextResponse) return me
  const { id } = await params
  try {
    await markRead(me.userId, id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return teamError(err, 'team-hub read')
  }
}
