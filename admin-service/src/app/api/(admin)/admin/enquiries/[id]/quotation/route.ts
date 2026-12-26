import { NextRequest, NextResponse } from 'next/server'
import { isRecordId } from '@/lib/admin/record-id'
import { requireAdminScope } from '@/lib/auth/jwt'
import { withPlan } from '@/lib/channels/route'
import { quoteEnquiry } from '@/lib/enquiries/quote'
import { adminApi } from '@/lib/i18n/api-text'
import { needScope } from '@/lib/support/inbox/errors'
import { QuoteDraftError } from '@/lib/support/wa-ai/quote-draft'

export const dynamic = 'force-dynamic'

/** "Make a quotation": a draft with the buyer and the product, or the one that is there already. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = await withPlan(await requireAdminScope(request, 'enquiries:write'), 'enquiries:write', 'Enquiries')
  if (admin instanceof NextResponse) return admin
  const denied = needScope(admin, 'quotations:write')
  if (denied) return denied
  const { id } = await params
  try {
    const quote = isRecordId(id) ? await quoteEnquiry(id, { adminId: admin.adminId, role: admin.role, scopes: admin.scopes ?? [] }) : null
    if (!quote) return NextResponse.json({ error: await adminApi('notFound') }, { status: 404 })
    return NextResponse.json(quote, { status: quote.created ? 201 : 200 })
  } catch (err) {
    if (err instanceof QuoteDraftError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('[enquiries] no quotation', (err as Error)?.name)
    return NextResponse.json({ error: await adminApi('theQuotationCouldNotBeCreated') }, { status: 500 })
  }
}
