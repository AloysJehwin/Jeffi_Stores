import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError, viewerOf } from '@/lib/tasks/api'
import { deleteIssue, getIssue, updateIssue } from '@/lib/tasks/issues'
import { IssueInputSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ issue: await getIssue((await params).ref, viewerOf(admin)) })
  } catch (err) {
    return taskError(err, 'tasks issue')
  }
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, IssueInputSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ issue: await updateIssue(admin.adminId, (await params).ref, body.data, viewerOf(admin)) })
  } catch (err) {
    return taskError(err, 'tasks issue update')
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteIssue((await params).ref)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks issue delete')
  }
}
