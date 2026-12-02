import { NextRequest, NextResponse } from 'next/server'
import { adminFor } from '@/lib/support/http'
import { team } from '@/lib/support/inbox/api/ops'

export const dynamic = 'force-dynamic'

// Team members a chat can be assigned to.
export async function GET(request: NextRequest) {
  const admin = await adminFor(request, 'customers:read')
  if (admin instanceof NextResponse) return admin
  return team()
}
