import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { sendAdminOTPEmail } from '@/lib/email'
import { resolveAdminByEmail, enforceCertGate } from '@/lib/auth/admin-identity'
import { reviewCodeFor, reviewOtpKey } from '@/lib/auth/admin-review'

export const dynamic = 'force-dynamic'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Layer 2 (identity) — send an email OTP to a registered admin. By product choice this
// endpoint blocks on the email step for non-admins (returns 404) rather than masking
// existence: the panel is gated by mTLS, so account-enumeration risk is acceptable and a
// clear "no admin account" message is preferred over silently advancing to the OTP step.
export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json().catch(() => ({}))
    if (!email || typeof email !== 'string' || !EMAIL_RE.test(email)) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.validEmailRequired') }, { status: 400 })
    }

    const rate = await checkSendOtpRateLimit(email)
    if (!rate.allowed) {
      const t = await getTranslations('admin.core')
      return NextResponse.json(
        { error: t('api.auth.waitBeforeCode'), retryAfter: rate.retryAfter },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } }
      )
    }

    // Validate the admin/moderator exists BEFORE sending anything. Unknown emails are
    // rejected here so the client stays on the email step instead of the OTP step.
    const admin = await resolveAdminByEmail(email)
    if (!admin) {
      const t = await getTranslations('admin.core')
      return NextResponse.json({ error: t('api.auth.noAdminAccount') }, { status: 404 })
    }

    // Cert gate (prod). A cert failure for a real admin is a genuine 403.
    const certCN = request.headers.get('x-client-cert-cn') || ''
    const certSerial = request.headers.get('x-client-cert-serial') || ''
    const gate = await enforceCertGate(admin, certCN, certSerial)
    if (!gate.ok) {
      return NextResponse.json({ error: gate.error }, { status: gate.status })
    }

    // The review account is sent nothing: its code is the configured one. The rest of the step is the same.
    const reviewCode = reviewCodeFor(request.headers, admin)
    if (reviewCode) {
      await storeOTP(reviewOtpKey(email), reviewCode)
    } else {
      const otp = generateOTP()
      await storeOTP(email, otp)
      await sendAdminOTPEmail(email, otp, admin.first_name || undefined)
    }
    await recordSendOtp(email)

    const t = await getTranslations('admin.core')
    return NextResponse.json({ message: t('api.auth.codeSent'), nextCooldown: rate.nextCooldown })
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
