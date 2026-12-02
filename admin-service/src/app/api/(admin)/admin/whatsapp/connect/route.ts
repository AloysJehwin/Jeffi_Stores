import { NextRequest, NextResponse } from 'next/server'
import { adminFor, ownerOnly } from '@/lib/support/http'
import { connect, disconnect } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// Link the store's own number (Embedded Signup result) / unlink it. Store owner only.
export async function POST(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return connect(request, admin)
}

export async function DELETE(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:write')
  if (admin instanceof NextResponse) return admin
  const denied = ownerOnly(admin)
  if (denied) return denied
  return disconnect(admin)
}
