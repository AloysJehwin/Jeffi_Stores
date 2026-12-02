import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerOnly } from '@/lib/support/http'
import { saveSettings } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// The store-wide inbox AI settings. Store owner only.
export async function PUT(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return saveSettings(request)
}
