import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { refreshConnectionProfile } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// Pull the display name, photo and about text from Meta again.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  return refreshConnectionProfile(admin)
}
