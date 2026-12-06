import { NextRequest, NextResponse } from 'next/server'
import { verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { issuePortalToken, setPortalCookie } from '@/lib/auth/portal-session'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const otpKey = (email: string) => `certportal:${email.toLowerCase()}`

export async function POST(request: NextRequest) {
  try {
    const { email, code } = await request.json().catch(() => ({}))
    if (!email || !code || typeof email !== 'string' || typeof code !== 'string') {
      return NextResponse.json({ error: await controllerApi('emailAndCodeAreRequired') }, { status: 400 })
    }
    const key = otpKey(email)
    const result = await verifyOTP(key, code.trim())
    if (!result.valid) return NextResponse.json({ error: result.message || 'Invalid or expired code' }, { status: 401 })
    await deleteOTP(key)
    // Verified login clears the resend cooldown so login→logout→login never inherits the backoff.
    await resetSendOtpCounter(key).catch(() => {})
    const token = await issuePortalToken(email, null)
    return setPortalCookie(NextResponse.json({ email: email.toLowerCase() }), token, request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return NextResponse.json({ error: await controllerApi('internalServerError') }, { status: 500 })
  }
}
