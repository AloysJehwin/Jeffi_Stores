import { NextRequest, NextResponse } from 'next/server'
import { verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { markEmailVerified } from '@/lib/tenant-registry'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'
import { needsTerms, saveTerms } from '@controller/lib/ecom/terms'
import { controllerApi } from '@/lib/i18n/api-text'

// Ecom OWNER verify-otp → creates/finds the owner + issues an owner session.
// Same endpoint for signup + signin (findOrCreateOwner upserts). name optional (new signups).
// A new account needs acceptTerms: without it the answer is { needTerms: true } and the code stays good for the next try.
export async function POST(request: NextRequest) {
  try {
    const { email, otp, name, acceptTerms } = await request.json()
    if (!email || !otp) return NextResponse.json({ error: await controllerApi('emailAndOtpAreRequired') }, { status: 400 })

    const result = await verifyOTP(email, otp)
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })
    if (await needsTerms(email, acceptTerms)) return NextResponse.json({ needTerms: true })

    const signals = extractSessionSignals(request)
    const { sid, owner } = await issueOwnerSession({ email, name: name || null, signals })
    await markEmailVerified(owner.id).catch(() => {})
    await saveTerms(owner.id, acceptTerms)
    fireAndForget('ecom_signup', () => recordOwnerSignIn(owner, request))
    await deleteOTP(email)
    await resetSendOtpCounter(email)

    const res = NextResponse.json({
      message: await controllerApi('signedIn'),
      owner: { id: owner.id, email: owner.email, name: owner.name },
    })
    return setOwnerCookie(res, sid, request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToVerifyOtp') }, { status: 500 })
  }
}
