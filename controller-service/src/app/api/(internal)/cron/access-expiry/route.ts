import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { expireDueGrants } from '@controller/lib/team-access/grants'
import { expireDueMembers } from '@controller/lib/team-access/members'

export const dynamic = 'force-dynamic'

// CRON_JOBS `access_expiry` (daily): revokes cloud grants past their expiry, and suspends controller members past their
// access end date (signing them out and revoking their grants).
export async function POST(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const members = await expireDueMembers()
  const grants = await expireDueGrants()
  if (grants.failed) console.warn('[access-expiry] grants not revoked', grants.failed)
  return NextResponse.json({ ok: true, members, ...grants })
}
