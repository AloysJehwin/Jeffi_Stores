import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseData, taskError } from '@/lib/tasks/api'
import { addAttachment, listAttachments } from '@/lib/tasks/attachments'
import { TaskError } from '@/lib/tasks/errors'
import { uuid } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ attachments: await listAttachments((await params).ref) })
  } catch (err) {
    return taskError(err, 'tasks attachments')
  }
}

/** multipart: `file`, and `commentId` to attach it to a comment. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) throw new TaskError(400, 'attachmentMissingFile')
    const rawComment = form?.get('commentId')
    let commentId: string | null = null
    if (typeof rawComment === 'string' && rawComment) {
      const c = await parseData(rawComment, uuid)
      if (!c.ok) return c.res
      commentId = c.data
    }
    return NextResponse.json({ attachment: await addAttachment(admin.adminId, (await params).ref, file, commentId) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks attachment upload')
  }
}
