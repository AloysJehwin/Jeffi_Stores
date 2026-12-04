import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { quickRepliesList, quickReplyCreate } from '@/lib/whatsapp/api-actions'

export const dynamic = 'force-dynamic'

// The team's saved replies (/shortcut in the composer).
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  return quickRepliesList()
}

export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return quickReplyCreate(request, admin)
}
