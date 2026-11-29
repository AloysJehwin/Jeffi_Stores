import { NextRequest, NextResponse } from 'next/server'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { requireStepUp, updatePolicy } from '@/lib/auth/account-security'
import { isPlatformOwner } from '@/lib/auth/scopes'

export const dynamic = 'force-dynamic'

// The store's admin sign-in policy (owner only): allowed methods, passkey-required roles, minimum factors and step-ups.
export async function PUT(request: NextRequest) {
  const admin = await authenticateAdmin(request)
  if (!admin?.sessionId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isPlatformOwner(admin.role)) return NextResponse.json({ error: 'Only the store owner can change the sign-in policy.' }, { status: 403 })
  const stepUp = await requireStepUp(request, admin, 'security')
  if (stepUp) return stepUp
  return updatePolicy(request, admin, await request.json().catch(() => ({})))
}
