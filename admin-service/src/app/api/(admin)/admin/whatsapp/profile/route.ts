import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerOnly } from '@/lib/support/http'
import { refreshConnectionProfile } from '@/lib/whatsapp/api'
import { getProfile, patchProfile } from '@/lib/whatsapp/profile-api'

export const dynamic = 'force-dynamic'

// The number's public business profile and display-name status, as Meta has them.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  return getProfile()
}

// Edit about, description, address, email, websites and category. Store owner only.
export async function PATCH(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return patchProfile(request)
}

// Pull the display name, photo and about text from Meta again.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return refreshConnectionProfile(admin)
}
