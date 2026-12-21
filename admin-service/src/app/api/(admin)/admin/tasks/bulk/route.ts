import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { bulkUpdate } from '@/lib/tasks/bulk'
import { BulkSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, BulkSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json(await bulkUpdate(admin.adminId, body.data.ids, body.data.action, body.data.value ?? null))
  } catch (err) {
    return taskError(err, 'tasks bulk')
  }
}
