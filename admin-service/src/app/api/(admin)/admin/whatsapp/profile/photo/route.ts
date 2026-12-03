import { NextRequest, NextResponse } from 'next/server'
import { ownerFor } from '@/lib/support/http'
import { putProfilePhoto } from '@/lib/whatsapp/profile-api'

export const dynamic = 'force-dynamic'

// Replace the profile photo (multipart `file`, JPEG or PNG, under 5 MB). Store owner only.
export async function POST(request: NextRequest) {
  const admin = await ownerFor(request)
  if (admin instanceof NextResponse) return admin
  return putProfilePhoto(request)
}
