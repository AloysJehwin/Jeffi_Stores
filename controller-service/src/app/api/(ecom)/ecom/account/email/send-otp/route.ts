import { NextRequest, NextResponse } from 'next/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { sendOwnerOTPEmail } from '@/lib/shared/ecom-emails'
import { accountOwner } from '@controller/lib/ecom/phone-auth'

export const dynamic = 'force-dynamic'

// Signed-in owner verifies their account email: a code to that address. No body.
export async function POST(request: NextRequest) {
  try {
    const owner = await accountOwner(request)
    if (owner instanceof NextResponse) return owner
    if (owner.email_verified_at) return NextResponse.json({ message: 'Email already verified', emailVerified: true })

    const rl = await checkSendOtpRateLimit(owner.email)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Please wait ${rl.retryAfter}s before requesting another OTP.`, retryAfter: rl.retryAfter },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } }
      )
    }
    const otp = generateOTP()
    await storeOTP(owner.email, otp)
    const sent = await sendOwnerOTPEmail(owner.email, otp, owner.name)
    if (!sent.success) return NextResponse.json({ error: 'Failed to send OTP' }, { status: 500 })
    await recordSendOtp(owner.email)
    return NextResponse.json({ message: 'OTP sent', nextCooldown: rl.nextCooldown })
  } catch {
    return NextResponse.json({ error: 'Failed to send OTP' }, { status: 500 })
  }
}
