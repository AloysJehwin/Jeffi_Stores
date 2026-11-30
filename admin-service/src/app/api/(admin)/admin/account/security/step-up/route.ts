import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { stepUpChallenge, stepUpVerify } from '@/lib/auth/account-security'

export const dynamic = 'force-dynamic'

// Confirm it's you before a sensitive change. GET → the methods (and passkey options); POST {method:'totp', code}
// or {method:'passkey', challengeId, response} → this session counts as freshly confirmed.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return stepUpChallenge(request, admin)
}

export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return stepUpVerify(request, admin, await request.json().catch(() => ({})))
}
