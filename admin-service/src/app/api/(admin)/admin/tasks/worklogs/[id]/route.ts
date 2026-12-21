import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, taskError } from '@/lib/tasks/api'
import { deleteWorklog } from '@/lib/tasks/worklogs'

export const dynamic = 'force-dynamic'

const MANAGERS = ['super_admin', 'admin']

/** One's own entry; super admins and admins remove anyone's. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:write')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteWorklog(admin.adminId, idOf((await params).id, 'worklogNotFound'), MANAGERS.includes(admin.role))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks worklog delete')
  }
}
