import { NextRequest, NextResponse } from 'next/server'
import { verifyPhoneOTP } from '@/lib/auth/otp'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { findOwnerByVerifiedPhone, normalizeOwnerPhone } from '@/lib/tenant-registry'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'
import { createPhoneTicket } from '@controller/lib/ecom/phone-auth'
import { attachOutreachSitesByPhone } from '@controller/lib/outreach/claim'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Ecom OWNER phone sign-in, step 2. body: { phone, code }.
// An owner with this verified phone is signed in. Otherwise the proven phone is held in a short-lived ticket and the
// client is asked for an email: { needEmail: true, ticket }.
export async function POST(request: NextRequest) {
  try {
    const { phone, code } = await request.json().catch(() => ({}))
    const p = normalizeOwnerPhone(String(phone || ''))
    if (!p || !code) return NextResponse.json({ error: await controllerApi('mobileNumberAndCodeAreRequired') }, { status: 400 })

    const result = await verifyPhoneOTP(p.local, String(code))
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })

    const existing = await findOwnerByVerifiedPhone(p.e164)
    if (!existing) return NextResponse.json({ needEmail: true, ticket: await createPhoneTicket(p.e164) })

    // The phone is proven: outreach Showcases made for this number become theirs.
    await attachOutreachSitesByPhone(existing.id, p.e164)
    const { sid, owner } = await issueOwnerSession({ email: existing.email, signals: extractSessionSignals(request) })
    fireAndForget('ecom_signup', () => recordOwnerSignIn(owner, request))
    const res = NextResponse.json({ message: await controllerApi('signedIn'), owner: { id: owner.id, email: owner.email, name: owner.name } })
    return setOwnerCookie(res, sid, request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToVerifyOtp') }, { status: 500 })
  }
}
