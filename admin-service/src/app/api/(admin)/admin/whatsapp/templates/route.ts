import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerOnly } from '@/lib/support/http'
import { templateList } from '@/lib/support/inbox/api/dispatch'
import { resubmitTemplates } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// WhatsApp templates this store can send from the inbox, with their approval state.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  return templateList('inbox')
}

// Resubmit the templates to the store's own WhatsApp account (rejected or missing ones). Store owner only.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return resubmitTemplates(admin)
}
