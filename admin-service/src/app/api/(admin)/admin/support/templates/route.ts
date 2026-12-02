import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { templateList } from '@/lib/support/inbox/api/dispatch'

export const dynamic = 'force-dynamic'

// WhatsApp templates this store can send from the inbox, with their approval state.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'customers:read')
  if (admin instanceof NextResponse) return admin
  return templateList()
}
