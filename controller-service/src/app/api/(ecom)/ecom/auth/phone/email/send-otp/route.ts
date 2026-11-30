import { NextRequest, NextResponse } from 'next/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { sendOwnerOTPEmail } from '@/lib/shared/ecom-emails'
import { EMAIL_RE, readPhoneTicket } from '@controller/lib/ecom/phone-auth'

export const dynamic = 'force-dynamic'

// Phone sign-in, email step: a code to the email the owner gives. body: { ticket, email }.
export async function POST(request: NextRequest) {
  try {
    const { ticket, email } = await request.json().catch(() => ({}))
    if (!(await readPhoneTicket(ticket))) {
      return NextResponse.json({ error: 'Your phone check expired. Start again.' }, { status: 410 })
    }
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) {
      return NextResponse.json({ error: 'Valid email is required' }, { status: 400 })
    }
    const addr = email.trim().toLowerCase()
    if (isSystemOwnerEmail(addr)) return NextResponse.json({ error: 'This account cannot sign in' }, { status: 400 })

    const rl = await checkSendOtpRateLimit(addr)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Please wait ${rl.retryAfter}s before requesting another OTP.`, retryAfter: rl.retryAfter },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } }
      )
    }
    const otp = generateOTP()
    await storeOTP(addr, otp)
    const sent = await sendOwnerOTPEmail(addr, otp, null)
    if (!sent.success) return NextResponse.json({ error: 'Failed to send OTP' }, { status: 500 })
    await recordSendOtp(addr)
    return NextResponse.json({ message: 'OTP sent', email: addr, nextCooldown: rl.nextCooldown })
  } catch {
    return NextResponse.json({ error: 'Failed to send OTP' }, { status: 500 })
  }
}
