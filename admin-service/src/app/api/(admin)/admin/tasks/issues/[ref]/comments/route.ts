import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { addComment, listComments } from '@/lib/tasks/comments'
import { CommentSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ comments: await listComments((await params).ref) })
  } catch (err) {
    return taskError(err, 'tasks comments')
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, CommentSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ comment: await addComment(admin.adminId, (await params).ref, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks comment')
  }
}
