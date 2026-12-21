import { NextRequest, NextResponse } from 'next/server'
import { requireAdminScope } from '@/lib/auth/jwt'
import { parseBody, taskError } from '@/lib/tasks/api'
import { addReminder, listReminders } from '@/lib/tasks/reminders'
import { ReminderSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ ref: string }> }

// The caller's own reminders, so reading tasks is enough.

export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ reminders: await listReminders(admin.adminId, (await params).ref) })
  } catch (err) {
    return taskError(err, 'tasks reminders')
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await requireAdminScope(request, 'tasks:read')
  if (admin instanceof NextResponse) return admin
  const body = await parseBody(request, ReminderSchema)
  if (!body.ok) return body.res
  try {
    return NextResponse.json({ reminder: await addReminder(admin.adminId, (await params).ref, body.data) }, { status: 201 })
  } catch (err) {
    return taskError(err, 'tasks reminder')
  }
}
