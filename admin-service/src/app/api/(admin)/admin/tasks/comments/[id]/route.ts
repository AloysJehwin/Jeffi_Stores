import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, parseBody, taskError } from '@/lib/tasks/api'
import { deleteComment, editComment } from '@/lib/tasks/comments'
import { CommentSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** The author only. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, CommentSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ comment: await editComment(admin.adminId, idOf((await params).id, 'commentNotFound'), body.data) })
  } catch (err) {
    return taskError(err, 'tasks comment edit')
  }
}

/** The author only; the comment is kept, marked deleted. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteComment(admin.adminId, idOf((await params).id, 'commentNotFound'))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks comment delete')
  }
}
