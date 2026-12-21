import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { z } from 'zod'
import { parseData, queryOf, taskError } from '@/lib/tasks/api'
import { RECORD_KINDS, searchRecords } from '@/lib/team-hub/records'

export const dynamic = 'force-dynamic'

const Query = z.object({ q: z.string().trim().min(1).max(100), kind: z.enum(RECORD_KINDS).optional() })

/** Store records for the "link a record" picker; searchRecords keeps to the kinds the caller can read. */
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const q = await parseData(queryOf(request), Query)
  if (!q.ok) return q.res
  try {
    return NextResponse.json({ hits: await searchRecords({ id: admin.adminId, role: admin.role, scopes: admin.scopes }, q.data.q, q.data.kind) })
  } catch (err) {
    return taskError(err, 'tasks record search')
  }
}
