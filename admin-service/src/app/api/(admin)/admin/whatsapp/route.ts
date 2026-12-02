import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { bootstrap } from '@/lib/whatsapp/api'

export const dynamic = 'force-dynamic'

// Connection, AI settings and who is asking: what the page needs to start.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'whatsapp:read')
  if (admin instanceof NextResponse) return admin
  return bootstrap(admin)
}
