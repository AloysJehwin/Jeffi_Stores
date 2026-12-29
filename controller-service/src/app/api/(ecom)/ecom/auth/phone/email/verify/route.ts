import { NextRequest, NextResponse } from 'next/server'
import { verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { issueOwnerSession, setOwnerCookie } from '@/lib/auth/owner-session'
import { isSystemOwnerEmail } from '@/lib/auth/system-owners'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { findOrCreateOwner, findOwnerByVerifiedPhone, markEmailVerified, setOwnerPhone } from '@/lib/tenant-registry'
import { recordOwnerSignIn } from '@controller/lib/attribution/persist'
import { fireAndForget } from '@controller/lib/attribution/fire'
import { deletePhoneTicket, EMAIL_RE, readPhoneTicket } from '@controller/lib/ecom/phone-auth'
import { attachOutreachSitesByPhone } from '@controller/lib/outreach/claim'
import { needsTerms, saveTerms } from '@controller/lib/ecom/terms'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Phone sign-in, last step. body: { ticket, email, code, name?, acceptTerms? }: a new account without acceptTerms gets
// { needTerms: true }, and ticket and code stay good for the next try.
// Finds or creates the owner by the proven email, attaches the proven phone as verified (409 when another owner holds
// it verified), marks the email verified and signs in. An owner who already has a different verified phone keeps it.
export async function POST(request: NextRequest) {
  try {
    const { ticket, email, code, name, acceptTerms } = await request.json().catch(() => ({}))
    const phone = await readPhoneTicket(ticket)
    if (!phone) return NextResponse.json({ error: await controllerApi('yourPhoneCheckExpiredStartAgain') }, { status: 410 })
    if (typeof email !== 'string' || !EMAIL_RE.test(email.trim()) || !code) {
      return NextResponse.json({ error: await controllerApi('emailAndCodeAreRequired') }, { status: 400 })
    }
    const addr = email.trim().toLowerCase()
    if (isSystemOwnerEmail(addr)) return NextResponse.json({ error: await controllerApi('thisAccountCannotSignIn') }, { status: 400 })

    const result = await verifyOTP(addr, String(code))
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })
    if (await needsTerms(addr, acceptTerms)) return NextResponse.json({ needTerms: true })

    const owner = await findOrCreateOwner(addr, typeof name === 'string' && name.trim() ? name.trim() : null)
    const holder = await findOwnerByVerifiedPhone(phone)
    if (holder && holder.id !== owner.id) {
      return NextResponse.json(
        { error: 'This mobile number is already verified on another account. Sign in with that account instead.' },
        { status: 409 }
      )
    }
    let phoneLinked = true
    if (owner.phone_verified_at && owner.phone !== phone) {
      phoneLinked = false
    } else {
      const set = await setOwnerPhone(owner.id, phone, { verified: true })
      if (!set.ok) {
        return NextResponse.json({ error: await controllerApi('thisMobileNumberIsAlreadyInUse') }, { status: 409 })
      }
    }
    await markEmailVerified(owner.id)
    await saveTerms(owner.id, acceptTerms)
    if (phoneLinked) await attachOutreachSitesByPhone(owner.id, phone)

    const { sid } = await issueOwnerSession({ email: addr, signals: extractSessionSignals(request) })
    fireAndForget('ecom_signup', () => recordOwnerSignIn(owner, request))
    await Promise.all([deletePhoneTicket(ticket), deleteOTP(addr), resetSendOtpCounter(addr)])

    const res = NextResponse.json({
      message: await controllerApi('signedIn'),
      phoneLinked,
      owner: { id: owner.id, email: owner.email, name: owner.name },
    })
    return setOwnerCookie(res, sid, request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return NextResponse.json({ error: 'Failed to verify' }, { status: 500 })
  }
}
