import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { sendRecordDocument } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// Send an order, invoice or quotation PDF to the customer's chat.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return sendRecordDocument(request, { admin })
}
