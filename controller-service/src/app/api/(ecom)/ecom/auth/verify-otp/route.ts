import { NextRequest, NextResponse } from 'next/server'
import { verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { markEmailVerified } from '@/lib/tenant-registry'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'

// Ecom OWNER verify-otp → creates/finds the owner + issues an owner session.
// Same endpoint for signup + signin (findOrCreateOwner upserts). name optional (new signups).
export async function POST(request: NextRequest) {
  try {
    const { email, otp, name } = await request.json()
    if (!email || !otp) return NextResponse.json({ error: 'Email and OTP are required' }, { status: 400 })

    const result = await verifyOTP(email, otp)
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })

    const signals = extractSessionSignals(request)
    const { sid, owner } = await issueOwnerSession({ email, name: name || null, signals })
    await markEmailVerified(owner.id).catch(() => {})
    fireAndForget('ecom_signup', () => recordOwnerSignIn(owner, request))
    await deleteOTP(email)
    await resetSendOtpCounter(email)

    const res = NextResponse.json({
      message: 'Signed in',
      owner: { id: owner.id, email: owner.email, name: owner.name },
    })
    return setOwnerCookie(res, sid, request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return NextResponse.json({ error: 'Failed to verify OTP' }, { status: 500 })
  }
}
