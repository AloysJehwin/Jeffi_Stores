import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { continueAfterIdentity, signInReviewAccount } from '@/lib/auth/admin-login'
import { isReviewAddress, reviewCodeFor, reviewOtpKey } from '@/lib/auth/admin-review'
import { resolveAdminByEmail, enforceCertGate } from '@/lib/auth/admin-identity'
import { logActivity } from '@/lib/shared/activity'

export const dynamic = 'force-dynamic'

// Layer 1 (identity) — verify the email OTP, then hand over to the admin's chosen second factor
// (or an enrolment step). Only the configured review account gets a session here.
export async function POST(request: NextRequest) {
  try {
    const { email, code } = await request.json().catch(() => ({}))
    if (!email || typeof email !== 'string' || !code || typeof code !== 'string') {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.emailAndCodeRequired') }, { status: 400 })
    }

    const isProduction = process.env.NODE_ENV === 'production'
    // Dev convenience: accept a fixed OTP locally so login works without SMTP/Redis.
    const devOtp = process.env.ADMIN_DEV_OTP || '000000'
    const devBypass = !isProduction && code === devOtp

    // Looked up early only for the configured review address, whose code lives under its own key.
    const account = isReviewAddress(request.headers, email) ? await resolveAdminByEmail(email) : null
    const reviewCode = account ? reviewCodeFor(request.headers, account) : null
    const otpKey = reviewCode ? reviewOtpKey(email) : email

    if (!devBypass) {
      const result = await verifyOTP(otpKey, code)
      if (!result.valid) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: result.message || t('api.auth.invalidOrExpiredCode') }, { status: 401 })
      }
      // A code stored before the configured one changed does not count.
      if (reviewCode && code !== reviewCode) {
        const t = await getTranslations('admin.core')
        return NextResponse.json({ error: t('api.auth.invalidOtp') }, { status: 401 })
      }
    }

    const admin = account ?? (await resolveAdminByEmail(email))
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.invalidOrExpiredCode') }, { status: 401 })
    }

    const certCN = request.headers.get('x-client-cert-cn') || ''
    const certSerial = request.headers.get('x-client-cert-serial') || ''
    const gate = await enforceCertGate(admin, certCN, certSerial)
    if (!gate.ok) {
      return NextResponse.json({ error: gate.error }, { status: gate.status })
    }

    // Consume the OTP (anti-replay).
    if (!devBypass) await deleteOTP(otpKey)
    // Verified login clears the resend cooldown so a fresh login (e.g. login→logout→login) never
    // inherits the previous backoff. Only a *verified* OTP resets it, so abuse protection is intact.
    await resetSendOtpCounter(email).catch(() => {})

    logActivity({
      userId: admin.user_id,
      kind: 'login',
      summary: 'Admin identity verified via email OTP',
      metadata: { provider: 'email_otp' },
    }).catch(() => {})

    if (reviewCode && !devBypass) return await signInReviewAccount(request, admin, gate.certCN)
    return await continueAfterIdentity(request, admin, { identity: 'email_otp', certCN: gate.certCN, surface: 'admin' })
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
