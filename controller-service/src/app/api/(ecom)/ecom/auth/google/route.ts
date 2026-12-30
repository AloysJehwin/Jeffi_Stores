import { NextRequest, NextResponse } from 'next/server'
import { verifyGoogle } from '@/lib/shared/google-verify'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { markEmailVerified } from '@/lib/tenant-registry'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'
import { needsTerms, saveTerms } from '@controller/lib/ecom/terms'
import { controllerApi } from '@/lib/i18n/api-text'

// Ecom OWNER Google sign-in/up. Reuses the shared Google token verification, then
// upserts the owner + issues an owner session. body: { idToken } or { accessToken }, and acceptTerms for a new account
// (without it: { needTerms: true, email }, and the page posts the same token again).
export async function POST(request: NextRequest) {
  try {
    const { idToken, accessToken, acceptTerms } = await request.json()
    const identity = await verifyGoogle({ idToken, accessToken })
    if (!identity) return NextResponse.json({ error: await controllerApi('invalidGoogleToken') }, { status: 401 })
    if (await needsTerms(identity.email, acceptTerms)) return NextResponse.json({ needTerms: true, email: identity.email })

    const name = identity.name || [identity.given_name, identity.family_name].filter(Boolean).join(' ') || null
    const signals = extractSessionSignals(request)
    const { sid, owner } = await issueOwnerSession({ email: identity.email, name, signals })
    await markEmailVerified(owner.id).catch(() => {})
    await saveTerms(owner.id, acceptTerms)
    fireAndForget('ecom_signup', () => recordOwnerSignIn(owner, request))

    const res = NextResponse.json({
      message: await controllerApi('signedIn'),
      owner: { id: owner.id, email: owner.email, name: owner.name },
    })
    return setOwnerCookie(res, sid, request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return NextResponse.json({ error: await controllerApi('googleSignInFailed') }, { status: 500 })
  }
}
