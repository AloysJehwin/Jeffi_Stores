import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { sendRecordDocument } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// "Send on WhatsApp" from an order, invoice or quotation page: opens the customer's chat when there is none.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'customers:write')
  if (admin instanceof NextResponse) return admin
  return sendRecordDocument(request, { admin })
}
