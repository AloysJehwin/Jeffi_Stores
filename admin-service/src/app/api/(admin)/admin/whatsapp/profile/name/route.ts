import { NextRequest, NextResponse } from 'next/server'
import { ownerFor } from '@/lib/support/http'
import { postDisplayName } from '@/lib/whatsapp/profile-api'

export const dynamic = 'force-dynamic'

// Ask Meta to review a new display name. Store owner only.
export async function POST(request: NextRequest) {
  const admin = await ownerFor(request)
  if (admin instanceof NextResponse) return admin
  return postDisplayName(request)
}
