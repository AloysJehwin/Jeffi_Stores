import { NextRequest, NextResponse } from 'next/server'
import { verifySecondFactorPasskey } from '@/lib/auth/admin-login'

export const dynamic = 'force-dynamic'

// Second factor by passkey: {ticket} → options; {ticket, challengeId, response} → the session.
export async function POST(request: NextRequest) {
  try {
    return await verifySecondFactorPasskey(request, await request.json().catch(() => ({})), 'admin')
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
