import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { isRecordId } from '@/lib/admin/record-id'
import { requireAdminScope } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { withPlan } from '@/lib/channels/route'
import { mailBuyer, type MailOutcome } from '@/lib/enquiries/reply'
import { adminApi } from '@/lib/i18n/api-text'
import { parseBody } from '@/lib/shared/validate'

export const dynamic = 'force-dynamic'

const Mail = z.object({ subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(10_000) })

const REFUSED: Record<Exclude<MailOutcome, 'sent'>, [string, number]> = {
  missing: ['notFound', 404],
  no_mail: ['enquiryNoMail', 400],
  failed: ['failedToSendEmail', 502],
}

/** A staff member's answer by mail. Writing to a buyer by hand is the mailer's permission, as on an order. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const refuse = async (key: string, status: number) => NextResponse.json({ error: await adminApi(key) }, { status })
  if (!hasScope(admin.role, admin.scopes, 'mailer:write')) return refuse('customCustomerEmailsAreNotIncludedIn', 403)
  const { id } = await params
  if (!isRecordId(id)) return refuse('notFound', 404)
  const parsed = parseBody(Mail, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const outcome = await mailBuyer(id, parsed.data)
  return outcome === 'sent' ? NextResponse.json({ success: true }) : refuse(...REFUSED[outcome])
}
