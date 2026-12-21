import { NextRequest, NextResponse } from 'next/server'
import { supportGate } from '@controller/lib/owner-support/access'
import { teamNumberStatus } from '@controller/lib/team-whatsapp/number'

export const dynamic = 'force-dynamic'

/** Whether a Team WhatsApp number is bound (masked), for the Support tab and the hand-off option. */
export async function GET(request: NextRequest) {
  const p = await supportGate(request, 'read')
  if (p instanceof NextResponse) return p
  return NextResponse.json(await teamNumberStatus())
}
