import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { addPasskey, requireStepUp } from '@/lib/auth/account-security'

export const dynamic = 'force-dynamic'

// Add a passkey: {} → registration options; {challengeId, response, name} → saved.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const stepUp = await requireStepUp(request, admin, 'security')
  if (stepUp) return stepUp
  return addPasskey(request, admin, await request.json().catch(() => ({})))
}
