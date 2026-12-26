import { NextRequest, NextResponse } from 'next/server'
import { isOTPVerified, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { shopCodeKey } from '@/lib/auth/shop-code-key'
import { queryOne, query } from '@/lib/shared/db'
import { issueUserToken, USER_SESSION_TTL_S } from '@/lib/auth/issue-session'
import { extractSessionSignals } from '@/lib/auth/session-signals-request'
import { cookies } from 'next/headers'
import { logActivity } from '@/lib/shared/activity'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { cookieDomainOption } from '@/lib/auth/cookie-domain'
import { POLICY_VERSION } from '@/lib/legals/policies'
import { signupBirthDate } from '@/lib/auth/signup-dob'
import { GSTIN_INVALID, signupTaxId } from '@/lib/auth/signup-tax-id'
import { withApiErrors } from '@storefront/lib/api-messages'
import { storedPhone } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { optOutFragments } from '@/lib/auth/marketing-opt-out'
import { localeFragments, pageLocale } from '@/lib/i18n/page-locale'

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET environment variable is not set')

async function post(request: NextRequest) {
  try {
    const body = await request.json()
    const { email, firstName, lastName, phone, companyName, gstNumber, businessAddress, industry, dateOfBirth } = body
    // A GSTIN is Indian: a store abroad takes an optional tax ID, saved as '' when left out.
    const region = await getStoreRegion()

    if (!email || !firstName || !phone || !companyName || (region.isIndia && !gstNumber) || !businessAddress || !industry) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 })
    }
    const taxId = signupTaxId(gstNumber, region.isIndia)
    if (taxId === null) return NextResponse.json({ error: GSTIN_INVALID }, { status: 400 })

    const codeKey = shopCodeKey(email, 'signup')
    const otpValid = await isOTPVerified(codeKey)
    if (!otpValid) {
      return NextResponse.json({ error: 'Please verify your OTP first' }, { status: 400 })
    }

    // An Indian store keeps 10 digits; a store abroad saves E.164.
    const cleaned = storedPhone(phone, region.country)
    if (!cleaned) {
      return NextResponse.json({ error: region.isIndia ? 'Enter a valid 10-digit mobile number' : 'Enter a valid mobile number' }, { status: 400 })
    }

    const normalizedDob = signupBirthDate(dateOfBirth, region.country)
    if (normalizedDob === undefined) {
      return NextResponse.json({ error: 'Enter a valid date of birth' }, { status: 400 })
    }

    const existingUser = await queryOne<{ id: string }>(
      "SELECT id FROM users WHERE email = $1 AND user_type = 'business'",
      [email.toLowerCase()]
    )
    if (existingUser) {
      await deleteOTP(codeKey)
      return NextResponse.json({ error: 'A business account with this email already exists', code: 'ACCOUNT_EXISTS' }, { status: 400 })
    }

    const optOut = optOutFragments(region.country)
    const own = localeFragments(await pageLocale(request, true), 7)
    const newUser = await queryOne<any>(
      `INSERT INTO users (email, first_name, last_name, phone, is_active, user_type, last_login,
                         policies_accepted_version, policies_accepted_at, date_of_birth${optOut.column}${own.column})
       VALUES ($1, $2, $3, $4, true, 'business', NOW(), $5, NOW(), $6${optOut.value}${own.value})
       RETURNING *`,
      [email.toLowerCase(), firstName, lastName || null, cleaned, POLICY_VERSION, normalizedDob, ...own.params]
    )
    if (!newUser) return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })

    await query(
      `INSERT INTO business_profiles (user_id, company_name, gst_number, business_address, industry)
       VALUES ($1, $2, $3, $4, $5)`,
      [newUser.id, companyName.trim(), taxId, businessAddress.trim(), industry.trim()]
    )

    logActivity({
      userId: newUser.id,
      kind: 'signup',
      summary: 'Business account created',
      metadata: { email, source: 'business_otp', companyName },
    }).catch(() => {})

    createAdminNotification({
      type: 'b2b_signup_pending',
      category: 'b2b',
      title: 'New B2B account awaiting approval',
      message: `${companyName} (${email})`,
      link: `/admin/business/customers/${newUser.id}`,
      entityType: 'business_user',
      entityId: String(newUser.id),
      severity: 'warning',
      scope: 'business_customers:read',
    }).catch(() => {})

    const signals = extractSessionSignals(request)
    const { sid } = await issueUserToken({
      userId: newUser.id,
      email: newUser.email,
      type: 'business',
      extraClaims: { isBusiness: true, approvalStatus: 'pending' },
      userAgent: signals.userAgent,
      ip: signals.ip,
      acceptLanguage: signals.acceptLanguage,
      uaPlatform: signals.uaPlatform,
      fpHash: signals.fpHash,
    })

    const cookieStore = await cookies()
    const cookieOpts = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      maxAge: USER_SESSION_TTL_S,
      path: '/',
      ...cookieDomainOption(request.headers.get('x-forwarded-host') ?? request.headers.get('host')),
    }
    cookieStore.set('business_sid', sid, cookieOpts)
    cookieStore.set('session_id', newUser.id, cookieOpts)

    await deleteOTP(codeKey)
    await resetSendOtpCounter(codeKey)

    return NextResponse.json({
      message: 'Business account created successfully',
      approvalStatus: 'pending',
      user: { id: newUser.id, email: newUser.email, firstName: newUser.first_name },
    })
  } catch (err) {
    console.error('[route]', err)
    return NextResponse.json({ error: 'Failed to create account' }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
