import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerOnly } from '@/lib/support/http'
import { postDisplayName } from '@/lib/whatsapp/profile-api'

export const dynamic = 'force-dynamic'

// Ask Meta to review a new display name. Store owner only.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return postDisplayName(request)
}
