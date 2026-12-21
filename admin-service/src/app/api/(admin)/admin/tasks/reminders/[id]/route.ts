import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { idOf, taskError } from '@/lib/tasks/api'
import { deleteReminder } from '@/lib/tasks/reminders'

export const dynamic = 'force-dynamic'

/** The caller's own reminder only. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    await deleteReminder(admin.adminId, idOf((await params).id, 'reminderNotFound'))
    return NextResponse.json({ ok: true })
  } catch (err) {
    return taskError(err, 'tasks reminder delete')
  }
}
