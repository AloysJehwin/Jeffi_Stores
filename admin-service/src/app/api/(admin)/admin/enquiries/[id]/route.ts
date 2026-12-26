import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isRecordId } from '@/lib/admin/record-id'
import { requireAdminScope } from '@/lib/auth/jwt'
import { channelAdmin, withPlan } from '@/lib/channels/route'
import { changeEnquiry, deleteEnquiry, type ChangeOutcome } from '@/lib/enquiries/change'
import { enquiryDetail } from '@/lib/enquiries/detail'
import { ENQUIRY_STATUSES } from '@/lib/enquiries/sources'
import { adminApi } from '@/lib/i18n/api-text'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const refuse = async (key: string, status: number) => NextResponse.json({ error: await adminApi(key) }, { status })

/** One enquiry with what stands around it, as far as the caller may see it. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const admin = await channelAdmin(request, 'enquiries:read', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  const enquiry = isRecordId(id) ? await enquiryDetail(id, admin) : null
  return enquiry ? NextResponse.json({ enquiry }) : refuse('notFound', 404)
}

const uuid = z.string().uuid()
const Change = z.object({
  status: z.enum(ENQUIRY_STATUSES).optional(),
  assignedTo: uuid.nullable().optional(),
  note: z.string().max(5000).nullable().optional(),
  product: z.object({ productId: uuid, variantId: uuid.nullable().default(null) }).nullable().optional(),
  customerId: uuid.nullable().optional(),
})

const REFUSED: Record<Exclude<ChangeOutcome, 'done'>, [string, number]> = {
  missing: ['notFound', 404],
  person: ['enquiryPerson', 400],
  product: ['productNotFound', 400],
  customer: ['customerNotFound', 400],
}

/** Status, who works on it, the note, and what it was matched with. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isRecordId(id)) return refuse('notFound', 404)
  const parsed = parseBody(Change, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  if (!Object.values(parsed.data).some(v => v !== undefined)) return refuse('noFieldsToUpdate', 400)
  const outcome = await changeEnquiry(id, parsed.data, admin.adminId)
  if (outcome !== 'done') return refuse(...REFUSED[outcome])
  return NextResponse.json({ enquiry: await enquiryDetail(id, admin) })
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!isRecordId(id) || !(await deleteEnquiry(id))) return refuse('notFound', 404)
  return NextResponse.json({ success: true })
}
