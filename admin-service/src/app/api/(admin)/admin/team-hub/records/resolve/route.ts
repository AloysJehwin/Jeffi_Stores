import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireAdminScope } from '@/lib/auth/jwt'
import { resolveRecords, RECORD_KINDS } from '@/lib/team-hub/records'
import { parseBody, teamError } from '@/lib/team-hub/api'

export const dynamic = 'force-dynamic'

const Body = z.object({ refs: z.array(z.object({ kind: z.enum(RECORD_KINDS), id: z.string().uuid() })).max(50) })

// Cards for shared records, as this member may see them: a kind outside their scopes comes back denied, with no data.
export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'team_hub:read')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, Body)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ cards: await resolveRecords({ id: admin.adminId, role: admin.role, scopes: admin.scopes }, body.data.refs) })
  } catch (err) {
    return teamError(err, 'team-hub records')
  }
}
