import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, taskError } from '@/lib/tasks/api'
import { deleteLink } from '@/lib/tasks/links'

export const dynamic = 'force-dynamic'

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteLink(admin.adminId, idOf((await params).id, 'linkNotFound'))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks link delete')
  }
}
