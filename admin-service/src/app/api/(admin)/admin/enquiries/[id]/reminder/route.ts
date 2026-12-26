import { NextRequest, NextResponse } from 'next/server'
import { isRecordId } from '@/lib/admin/record-id'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { remindOfEnquiry } from '@/lib/enquiries/follow-up'
import { adminApi } from '@/lib/i18n/api-text'
import { needScope } from '@/lib/support/inbox/errors'
import { parseBody, taskError, viewerOf } from '@/lib/tasks/api'
import { ReminderSchema } from '@/lib/tasks/schemas'

export const dynamic = 'force-dynamic'

/** "Remind me": a task of the caller's own, linked to the enquiry, with a reminder at that time. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const denied = needScope(admin, 'tasks:write')
  if (denied) return denied
  const { id } = await params
  const body = await parseBody(request, ReminderSchema)
  if (!body.ok) return body.res
  try {
    const made = isRecordId(id)
      ? await remindOfEnquiry(id, viewerOf(admin), body.data, (source, product) => (product ? adminApi('enquiryFollowUpProduct', { source, product }) : adminApi('enquiryFollowUp', { source })))
      : null
    return made ? NextResponse.json(made, { status: 201 }) : NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })
  } catch (err) {
    return taskError(err, 'enquiries reminder')
  }
}
