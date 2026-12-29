import { NextRequest, NextResponse } from 'next/server'
import { verifyPhoneOTP } from '@/lib/auth/otp'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { findOwnerByVerifiedPhone, normalizeOwnerPhone } from '@/lib/tenant-registry'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'
import { accountHintForPhone, createPhoneTicket } from '@controller/lib/ecom/phone-auth'
import { attachOutreachSitesByPhone } from '@controller/lib/outreach/claim'
import { controllerApi } from '@/lib/i18n/api-text'
import { readSignInLink } from '@controller/lib/ecom/sign-in-link'

export const dynamic = 'force-dynamic'

// Ecom OWNER phone sign-in, step 2. body: { phone, code } or { link, code } (the sign-in link's number, looked up here).
// An owner with this verified phone is signed in. Otherwise the proven phone is held in a short-lived ticket and the
// client is asked for an email: { needEmail: true, ticket, emailHint? } (emailHint: the masked account the number is
// loosely tied to, so the person links it instead of making a second account).
export async function POST(request: NextRequest) {
  try {
    const { phone, link, code } = await request.json().catch(() => ({}))
    let raw = phone
    if (link !== undefined) {
      raw = (await readSignInLink(link))?.phone
      if (!raw) return NextResponse.json({ error: await controllerApi('signInLinkEnded'), linkEnded: true }, { status: 410 })
    }
    const p = normalizeOwnerPhone(String(raw || ''))
    if (!p || !code) return NextResponse.json({ error: await controllerApi('mobileNumberAndCodeAreRequired') }, { status: 400 })

    const result = await verifyPhoneOTP(p.local, String(code))
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })

    const existing = await findOwnerByVerifiedPhone(p.e164)
    if (!existing) {
      const [ticket, emailHint] = await Promise.all([createPhoneTicket(p.e164), accountHintForPhone(p.e164)])
      return NextResponse.json(emailHint ? { needEmail: true, ticket, emailHint } : { needEmail: true, ticket })
    }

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
