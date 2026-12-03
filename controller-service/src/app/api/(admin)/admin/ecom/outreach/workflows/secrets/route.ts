import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { listSecretNames } from '@controller/lib/outreach/workflows/secrets'

export const dynamic = 'force-dynamic'

// GET → { secrets }: the names set in the platform's secrets, never values.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  return NextResponse.json({ secrets: listSecretNames() })
}
