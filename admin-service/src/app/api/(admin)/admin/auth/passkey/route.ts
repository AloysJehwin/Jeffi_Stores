import { NextRequest, NextResponse } from 'next/server'
import { passkeyIdentity } from '@/lib/auth/admin-login'
import { enforceCertGate } from '@/lib/auth/admin-identity'

export const dynamic = 'force-dynamic'

// Layer 1 by passkey, username-less: {} → options; {challengeId, response} → the second-factor step (or a session
// when the passkey's user verification counts as both layers). The certificate gate applies as for email codes.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const certCN = request.headers.get('x-client-cert-cn') || ''
    const certSerial = request.headers.get('x-client-cert-serial') || ''
    return await passkeyIdentity(request, body, 'admin', async admin => {
      const gate = await enforceCertGate(admin, certCN, certSerial)
      return gate.ok ? { ok: true, certCN: gate.certCN } : { ok: false, status: gate.status || 403, error: gate.error || 'Forbidden' }
    })
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
