import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { query } from '@/lib/shared/db'
import { continueAfterIdentity } from '@/lib/auth/admin-login'
import { resolveAdminByEmail, enforceCertGate } from '@/lib/auth/admin-identity'
import { logActivity } from '@/lib/shared/activity'
import { verifyGoogle } from '@/lib/shared/google-verify'

export const dynamic = 'force-dynamic'

// Layer 2 (identity) — Google sign-in for admins. Verifies the Google token, maps
// it to an ACTIVE admin (no auto-provisioning), enforces the cert gate, and issues
// the 5-min MFA ticket. Never mints admin_sid — TOTP is still required.
export async function POST(request: NextRequest) {
  try {
    const { idToken, accessToken } = await request.json().catch(() => ({}))
    if (!idToken && !accessToken) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.tokenRequired') }, { status: 400 })
    }

    const payload = await verifyGoogle({ idToken, accessToken })
    if (!payload) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.invalidGoogleToken') }, { status: 401 })
    }

    const admin = await resolveAdminByEmail(payload.email)
    if (!admin || (admin.google_id && admin.google_id !== payload.sub)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.notAuthorizedAdmin') }, { status: 403 })
    }

    const certCN = request.headers.get('x-client-cert-cn') || ''
    const certSerial = request.headers.get('x-client-cert-serial') || ''
    const gate = await enforceCertGate(admin, certCN, certSerial)
    if (!gate.ok) {
      return NextResponse.json({ error: gate.error }, { status: gate.status })
    }

    // Backfill google_id on first Google login (email already matched an admin).
    if (!admin.google_id) {
      query(`UPDATE users SET google_id = $1 WHERE id = $2 AND google_id IS NULL`, [payload.sub, admin.user_id]).catch(
        () => {}
      )
    }

    logActivity({
      userId: admin.user_id,
      kind: 'login',
      summary: 'Admin identity verified via Google',
      metadata: { provider: 'google' },
    }).catch(() => {})

    return await continueAfterIdentity(request, admin, { identity: 'google', certCN: gate.certCN, surface: 'admin' })
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
