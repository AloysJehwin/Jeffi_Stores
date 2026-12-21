import { NextRequest, NextResponse } from 'next/server'
import { isControllerRole } from '@/lib/controller-auth/roles'
import { supportGate } from '@controller/lib/owner-support/access'
import { listMembers } from '@controller/lib/team-whatsapp/store'

export const dynamic = 'force-dynamic'

/** Active controller members to assign a chat to (?role= one team). */
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  const role = request.nextUrl.searchParams.get('role')
  return NextResponse.json({ members: await listMembers(isControllerRole(role) ? role : null) })
}
