import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { confirmTotp, removeTotp, requireStepUp, startTotp } from '@/lib/auth/account-security'

export const dynamic = 'force-dynamic'

// Authenticator app: POST {} → a secret and QR to scan; POST {secret, code} → set up (or replace); DELETE → remove.
export async function POST(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const stepUp = await requireStepUp(request, admin, 'security')
  if (stepUp) return stepUp
  const body = await request.json().catch(() => ({}))
  return body?.secret ? confirmTotp(request, admin, body.secret, body.code) : startTotp(admin)
}

export async function DELETE(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const stepUp = await requireStepUp(request, admin, 'security')
  if (stepUp) return stepUp
  return removeTotp(request, admin)
}
