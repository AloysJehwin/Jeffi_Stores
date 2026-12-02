import { NextRequest, NextResponse } from 'next/server'
import { verifyCronRequest } from '@/lib/shared/cron-auth'
import { expireDueGrants } from '@controller/lib/team-access/grants'
import { expireDueMembers } from '@controller/lib/team-access/members'
import { rotateCertificates } from '@controller/lib/team-access/provisioning/certificates'

export const dynamic = 'force-dynamic'

// CRON_JOBS `access_expiry` (daily): revokes cloud grants past their expiry, suspends controller members past their
// access end date (signing them out and revoking their grants), then keeps members' controller certificates current
// (rotation before expiry, per the Certificates mode on Team & access → Access).
export async function POST(request: NextRequest) {
  if (!verifyCronRequest(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const members = await expireDueMembers()
  const grants = await expireDueGrants()
  if (grants.failed) console.warn('[access-expiry] grants not revoked', grants.failed)
  const certificates = await rotateCertificates().catch(err => {
    console.error('[access-expiry] certificate rotation failed', (err as Error)?.message)
    return null
  })
  return NextResponse.json({ ok: true, members, ...grants, certificates })
}
