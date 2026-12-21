import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { WorklogSchema } from '@/lib/tasks/schemas'
import { addWorklog, listWorklogs } from '@/lib/tasks/worklogs'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ worklogs: await listWorklogs((await params).ref) })
  } catch (err) {
    return taskError(err, 'tasks worklogs')
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, WorklogSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ worklog: await addWorklog(admin.adminId, (await params).ref, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks worklog')
  }
}
