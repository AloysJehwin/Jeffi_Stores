import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp, savePreferredOrder, securityOverview } from '@/lib/auth/account-security'

export const dynamic = 'force-dynamic'

// Account security: the signed-in admin's own sign-in methods. GET = overview; PUT {methods} = the order (first is
// asked at sign-in) and which of text/WhatsApp and email codes are on.
export async function GET(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return NextResponse.json(await securityOverview(request, admin))
}

export async function PUT(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const stepUp = await requireStepUp(request, admin, 'security')
  if (stepUp) return stepUp
  const body = await request.json().catch(() => ({}))
  return savePreferredOrder(request, admin, body?.methods)
}
