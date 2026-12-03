import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerOnly } from '@/lib/support/http'
import { putProfilePhoto } from '@/lib/whatsapp/profile-api'

export const dynamic = 'force-dynamic'

// Replace the profile photo (multipart `file`, JPEG or PNG, under 5 MB). Store owner only.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return putProfilePhoto(request)
}
