import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { moveIssue } from '@/lib/tasks/move'
import { MoveSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

/** 409 with code 'transition' (workflow) or 'wip' (full column; resend with force: true). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ ref: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, MoveSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ issue: await moveIssue(admin.adminId, (await params).ref, body.data) })
  } catch (err) {
    return taskError(err, 'tasks move')
  }
}
