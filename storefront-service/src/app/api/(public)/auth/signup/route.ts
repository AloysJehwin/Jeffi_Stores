import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { isOTPVerified, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { shopCodeKey } from '@/lib/auth/shop-code-key'
import { sendWelcomeEmail } from '@/lib/email'
import { query, queryOne } from '@/lib/shared/db'
import { issueUserToken, USER_SESSION_TTL_S } from '@/lib/auth/issue-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { logActivity } from '@/lib/shared/activity'
import { cookieDomainOption } from '@/lib/auth/cookie-domain'
import { POLICY_VERSION } from '@/lib/legals/policies'
import { signupBirthDate } from '@/lib/auth/signup-dob'
import { attributeReferral } from '@/lib/referrals/attribute'
import { clearReferralCookie, readReferralCookie } from '@/lib/referrals/cookie'
import { withApiErrors } from '@storefront/lib/api-messages'
import { storedPhone } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { optOutFragments } from '@/lib/auth/marketing-opt-out'
import { localeFragments, pageLocale } from '@/lib/i18n/page-locale'

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is not set')
}

async function post(request: NextRequest) {
  const t = await getTranslations('auth')
  try {
    const body = await request.json()
    const { email, firstName, lastName, phone, channel, dateOfBirth } = body

    if (!email || !firstName) {
      return NextResponse.json({ error: t('errors.emailNameRequired') }, { status: 400 })
    }

    if (!phone) {
      return NextResponse.json({ error: t('errors.mobileRequired') }, { status: 400 })
    }

    const region = await getStoreRegion()
    const normalizedDob = signupBirthDate(dateOfBirth, region.country)
    if (normalizedDob === undefined) {
      return NextResponse.json({ error: t('errors.invalidDob') }, { status: 400 })
    }

    const codeKey = shopCodeKey(email, 'signup')
    const otpValid = await isOTPVerified(codeKey)
    if (!otpValid) {
      return NextResponse.json({ error: t('errors.verifyOtpFirst') }, { status: 400 })
    }

    let normalizedPhone = null
    if (phone) {
      // An Indian store keeps 10 digits; a store abroad saves E.164.
      normalizedPhone = storedPhone(phone, region.country)
      if (!normalizedPhone) {
        return NextResponse.json({ error: t(region.isIndia ? 'errors.invalidMobile' : 'phone.invalidPhoneIntl') }, { status: 400 })
      }
    }

    const existingUser = await queryOne("SELECT id FROM users WHERE email = $1 AND user_type != 'business'", [
      email.toLowerCase(),
    ])

    if (existingUser) {
      await deleteOTP(codeKey)
      return NextResponse.json({ error: t('errors.emailRegistered') }, { status: 400 })
    }

    const optOut = optOutFragments((await getStoreRegion()).country)
    const own = localeFragments(await pageLocale(request), 9)
    const newUser = await queryOne(
      `INSERT INTO users (email, first_name, last_name, phone, is_active, last_login,
                         policies_accepted_version, policies_accepted_at, notification_channel, date_of_birth${optOut.column}${own.column})
       VALUES ($1, $2, $3, $4, $5, NOW(), $6, NOW(), $7, $8${optOut.value}${own.value})
       RETURNING *`,
      [
        email.toLowerCase(),
        firstName,
        lastName || null,
        normalizedPhone,
        true,
        POLICY_VERSION,
        channel || 'email',
        normalizedDob,
        ...own.params,
      ]
    )

    if (!newUser) {
      return NextResponse.json({ error: t('errors.createFailed') }, { status: 500 })
    }

    // The guest's cart and wishlist come along to the new account, as they do on sign-in.
    const guestSessionId = request.cookies.get('session_id')?.value
    if (guestSessionId?.startsWith('guest_')) {
      const guestUser = await queryOne('SELECT id FROM users WHERE session_id = $1 AND is_guest = true', [guestSessionId])
      if (guestUser) await query('SELECT merge_guest_cart_to_user($1, $2)', [guestUser.id, newUser.id]).catch(() => {})
    }

    sendWelcomeEmail(email, firstName).catch(() => {})

    logActivity({
      userId: newUser.id,
      kind: 'signup',
      summary: `Account created`,
      metadata: { email, source: 'email_otp' },
    }).catch(() => {})

    const signals = extractSessionSignals(request)
    const referralCode = readReferralCookie(request)
    if (referralCode) await attributeReferral({ newUserId: newUser.id, code: referralCode, fpHash: signals.fpHash })

    const { sid } = await issueUserToken({
      userId: newUser.id,
      email: newUser.email,
      type: 'customer',
      userAgent: signals.userAgent,
      ip: signals.ip,
      acceptLanguage: signals.acceptLanguage,
      uaPlatform: signals.uaPlatform,
      fpHash: signals.fpHash,
    })

    await deleteOTP(codeKey)
    await resetSendOtpCounter(codeKey)

    const cookieOpts = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      maxAge: USER_SESSION_TTL_S,
      path: '/',
      ...cookieDomainOption(request.headers.get('x-forwarded-host') ?? request.headers.get('host')),
    }
    const res = NextResponse.json({
      message: 'Account created successfully',
      user: {
        id: newUser.id,
        email: newUser.email,
        firstName: newUser.first_name,
        lastName: newUser.last_name,
        phone: newUser.phone,
      },
    })
    res.cookies.set('user_sid', sid, cookieOpts)
    res.cookies.set('session_id', newUser.id, cookieOpts)
    if (referralCode) clearReferralCookie(res.cookies)
    return res
  } catch {
    return NextResponse.json({ error: t('errors.createFailed') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
