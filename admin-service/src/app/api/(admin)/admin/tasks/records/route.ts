import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseData, queryOf, taskError } from '@/lib/tasks/api'
import { RecordRefSchema } from '@/lib/tasks/schemas'
import { issuesForRecord } from '@/lib/tasks/records'

export const dynamic = 'force-dynamic'

/** Issues linked to one store record (kind 'customer': the issues about that customer). */
export async function GET(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const q = await parseData(queryOf(request), RecordRefSchema)
  if (!q.ok) return q.res
  try {
    return NextResponse.json({ issues: await issuesForRecord(q.data.kind, q.data.id) })
  } catch (err) {
    return taskError(err, 'tasks records')
  }
}
