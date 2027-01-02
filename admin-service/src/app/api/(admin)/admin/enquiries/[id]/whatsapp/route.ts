import { NextRequest, NextResponse } from 'next/server'
import { isRecordId } from '@/lib/admin/record-id'
import { requireAdminScope } from '@/lib/auth/jwt'
import { channelAdmin, withPlan } from '@/lib/channels/route'
import { enquiryChat, textBuyer } from '@/lib/enquiries/reply'
import { adminApi } from '@/lib/i18n/api-text'
import { parseBody } from '@/lib/shared/validate'
import { agentRef } from '@/lib/support/http'
import { inboxErrorResponse, needScope } from '@/lib/support/inbox/errors'
import { phoneChatSchema } from '@/lib/support/text/phone-chat'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const notFound = async () => NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })

async function failed(err: unknown) {
  const known = inboxErrorResponse(err)
  if (known) return known
  console.error('[enquiries] WhatsApp', (err as Error)?.name)
  return NextResponse.json({ error: await adminApi('enquiryWhatsAppFailed') }, { status: 500 })
}

/** The buyer's Support chat on the admin's number: whether it can be written to, and its 24-hour window. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await channelAdmin(request, 'enquiries:read', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const denied = needScope(admin, 'customers:read')
  if (denied) return denied
  const { id } = await params
  if (!isRecordId(id)) return notFound()
  try {
    return NextResponse.json(await enquiryChat(id))
  } catch (err) {
    return failed(err)
  }
}

/** Sends the staff member's answer: the text in an open window, else an approved template. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const denied = needScope(admin, 'customers:write')
  if (denied) return denied
  const { id } = await params
  if (!isRecordId(id)) return notFound()
  const parsed = parseBody(phoneChatSchema, await request.json().catch(() => ({})))
  if (!parsed.ok) return parsed.response
  try {
    return NextResponse.json(await textBuyer(await agentRef(admin), id, parsed.data))
  } catch (err) {
    return failed(err)
  }
}
