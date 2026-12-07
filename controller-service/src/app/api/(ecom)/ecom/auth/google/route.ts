import { NextRequest, NextResponse } from 'next/server'
import { verifyGoogle } from '@/lib/shared/google-verify'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { markEmailVerified } from '@/lib/tenant-registry'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'
import { controllerApi } from '@/lib/i18n/api-text'

// Ecom OWNER Google sign-in/up. Reuses the shared Google token verification, then
// upserts the owner + issues an owner session. body: { idToken } or { accessToken }.
export async function POST(request: NextRequest) {
  try {
    const { idToken, accessToken } = await request.json()
    const identity = await verifyGoogle({ idToken, accessToken })
    if (!identity) return NextResponse.json({ error: await controllerApi('invalidGoogleToken') }, { status: 401 })

    const name = identity.name || [identity.given_name, identity.family_name].filter(Boolean).join(' ') || null
    const signals = extractSessionSignals(request)
    const { sid, owner } = await issueOwnerSession({ email: identity.email, name, signals })
    await markEmailVerified(owner.id).catch(() => {})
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
