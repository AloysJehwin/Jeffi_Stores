import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, taskError } from '@/lib/tasks/api'
import { attachmentLink, deleteAttachment } from '@/lib/tasks/attachments'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** A redirect to a five-minute signed link; the file itself is never public. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    const url = await attachmentLink(idOf((await params).id, 'attachmentNotFound'))
    return NextResponse.redirect(url, { status: 302, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return taskError(err, 'tasks attachment')
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteAttachment(admin.adminId, idOf((await params).id, 'attachmentNotFound'))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks attachment delete')
  }
}
