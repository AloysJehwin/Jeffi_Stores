import { NextRequest, NextResponse } from 'next/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { sendAdminOTPEmail } from '@/lib/email'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const certPortalOtpKey = (email: string) => `certportal:${email.toLowerCase()}`

// Email-code alternative to Google for certificate.jeffistores.in. Any address may request a
// code (proving ownership is the whole point); the portal then lists only the certificates issued
// to that exact email, so an address with none sees an empty list.
export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json().catch(() => ({}))
    if (!email || typeof email !== 'string' || !EMAIL_RE.test(email)) {
      return NextResponse.json({ error: await controllerApi('aValidEmailIsRequired') }, { status: 400 })
    }
    const key = certPortalOtpKey(email)
    const rate = await checkSendOtpRateLimit(key)
    if (!rate.allowed) {
      return NextResponse.json(
        { error: await controllerApi('pleaseWaitBeforeRequestingAnotherCode'), retryAfter: rate.retryAfter },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } }
      )
    }
    const otp = generateOTP()
    await storeOTP(key, otp)
    await sendAdminOTPEmail(email, otp, undefined, { anyAccount: true })
    await recordSendOtp(key)
    return NextResponse.json({
      message: await controllerApi('aVerificationCodeHasBeenSentTo'),
      nextCooldown: rate.nextCooldown,
    })
  } catch {
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}
