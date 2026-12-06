import { NextRequest, NextResponse } from 'next/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { sendOwnerOTPEmail } from '@/lib/shared/ecom-emails'
import { EMAIL_RE, readPhoneTicket } from '@controller/lib/ecom/phone-auth'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Phone sign-in, email step: a code to the email the owner gives. body: { ticket, email }.
export async function POST(request: NextRequest) {
  try {
    const { ticket, email } = await request.json().catch(() => ({}))
    if (!(await readPhoneTicket(ticket))) {
      return NextResponse.json({ error: await controllerApi('yourPhoneCheckExpiredStartAgain') }, { status: 410 })
    }
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
      return NextResponse.json({ error: await controllerApi('validEmailIsRequired') }, { status: 400 })
    }
    const addr = email.trim().toLowerCase()
    if (isSystemOwnerEmail(addr)) return NextResponse.json({ error: await controllerApi('thisAccountCannotSignIn') }, { status: 400 })

    const rl = await checkSendOtpRateLimit(addr)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: await controllerApi('pleaseWaitSBeforeRequestingAnotherOtp', { retryAfter: String(rl.retryAfter) }), retryAfter: rl.retryAfter },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } }
      )
    }
    const otp = generateOTP()
    await storeOTP(addr, otp)
    const sent = await sendOwnerOTPEmail(addr, otp, null)
    if (!sent.success) return NextResponse.json({ error: await controllerApi('failedToSendOtp') }, { status: 500 })
    await recordSendOtp(addr)
    return NextResponse.json({ message: await controllerApi('otpSent'), email: addr, nextCooldown: rl.nextCooldown })
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToSendOtp') }, { status: 500 })
  }
}
