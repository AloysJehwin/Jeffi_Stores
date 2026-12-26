import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { shopCodeKey } from '@/lib/auth/shop-code-key'
import { sendOTPEmail } from '@/lib/email'
import { sendOTPSMS } from '@/lib/shared/sms'
import { sendOTPWhatsApp } from '@/lib/shared/whatsapp'
import { queryOne } from '@/lib/shared/db'
import { POLICY_VERSION } from '@/lib/legals/policies'
import { reviewLoginCode } from '@/lib/auth/review-login'
import { storedPhone } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { pageLocale } from '@/lib/i18n/page-locale'

export async function POST(request: NextRequest) {
  const t = await getTranslations('auth')
  try {
    const body = await request.json()
    const { identifier, isSignup, userType, phone, channel } = body
    let { email } = body

    // A store outside India signs its shoppers in by email.
    const textChannel = (channel === 'sms' || channel === 'whatsapp') && (await getStoreRegion()).isIndia ? channel : null

    // Login can identify an account by email OR verified mobile number. When the
    // supplied identifier is a phone (login-by-phone), resolve it to the account's
    // email so the rest of the flow (OTP store, verify, login) stays email-keyed.
    if (!isSignup && !email && identifier) {
      // Abroad any 8 digits after a calling code read as a number, so an email never does.
      const region = await getStoreRegion()
      const id = String(identifier)
      const asPhone = region.isIndia || !id.includes('@') ? storedPhone(id, region.country) : null
      if (asPhone) {
        const byPhone = await queryOne<any>(
          userType === 'business'
            ? "SELECT email FROM users WHERE phone = $1 AND phone_verified = true AND user_type = 'business' LIMIT 1"
            : "SELECT email FROM users WHERE phone = $1 AND phone_verified = true AND user_type != 'business' LIMIT 1",
          [asPhone]
        )
        if (!byPhone) {
          return NextResponse.json(
            { error: t('errors.noAccountMobile'), userNotFound: true },
            { status: 404 }
          )
        }
        email = byPhone.email
      } else {
        email = String(identifier).trim()
      }
    }

    if (!email) {
      return NextResponse.json({ error: t('errors.identifierRequired') }, { status: 400 })
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return NextResponse.json({ error: t('errors.invalidEmailFormat') }, { status: 400 })
    }
    email = email.toLowerCase()

    const codeKey = shopCodeKey(email, isSignup ? 'signup' : userType === 'business' ? 'business' : 'customer')
    const rateLimit = await checkSendOtpRateLimit(codeKey)
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: t('errors.waitForOtp', { seconds: rateLimit.retryAfter }),
          retryAfter: rateLimit.retryAfter,
        },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfter) } }
      )
    }

    let requiresPolicyAcceptance = false
    // The code signs in to this account, so it goes to the account's own email or proven mobile, never to a number
    // from the request. A sign-up has only its email, which the code proves.
    let ownPhone: string | null = null

    if (isSignup) {
      const existingUser = await queryOne(
        userType === 'business'
          ? "SELECT id FROM users WHERE email = $1 AND user_type = 'business'"
          : "SELECT id FROM users WHERE email = $1 AND user_type != 'business'",
        [email]
      )

      if (existingUser) {
        return NextResponse.json({ error: t('errors.emailRegistered'), userExists: true }, { status: 400 })
      }
      requiresPolicyAcceptance = true
    } else {
      const existingUser = await queryOne(
        userType === 'business'
          ? "SELECT id, phone, phone_verified, policies_accepted_version FROM users WHERE email = $1 AND user_type = 'business'"
          : "SELECT id, phone, phone_verified, policies_accepted_version FROM users WHERE email = $1 AND user_type != 'business'",
        [email]
      )

      if (!existingUser) {
        return NextResponse.json(
          { error: t('errors.noAccountEmail'), userNotFound: true },
          { status: 404 }
        )
      }
      requiresPolicyAcceptance = existingUser.policies_accepted_version !== POLICY_VERSION
      if (existingUser.phone_verified === true) ownPhone = existingUser.phone || null
    }

    // An older page or app would say the code went to the number it sent along, so it is asked to choose email.
    if (textChannel && !ownPhone && phone) {
      return NextResponse.json({ error: t('errors.mobileNotVerified') }, { status: 400 })
    }
    const sentVia = textChannel && ownPhone ? textChannel : 'email'

    const reviewCode = userType === 'business' ? null : reviewLoginCode(email)
    const otp = reviewCode ?? generateOTP()
    await storeOTP(codeKey, otp)

    let sendResult: { success: boolean }
    if (reviewCode) {
      sendResult = { success: true }
    } else if (sentVia === 'sms') {
      const ok = await sendOTPSMS({ phone: ownPhone, otp })
      sendResult = { success: ok }
    } else if (sentVia === 'whatsapp') {
      const ok = await sendOTPWhatsApp({ phone: ownPhone, otp })
      sendResult = { success: ok }
    } else {
      sendResult = await sendOTPEmail(email, otp, undefined, await pageLocale(request, userType === 'business'))
    }

    if (!sendResult.success) {
      const failure =
        sentVia === 'sms'
          ? t('errors.sendFailedSms')
          : sentVia === 'whatsapp'
            ? t('errors.sendFailedWhatsapp')
            : t('errors.sendFailedEmail')
      return NextResponse.json({ error: failure }, { status: 500 })
    }

    await recordSendOtp(codeKey)

    return NextResponse.json({
      message: `OTP sent successfully via ${sentVia}`,
      channel: sentVia,
      email,
      resolvedEmail: email,
      nextCooldown: rateLimit.nextCooldown,
      requiresPolicyAcceptance,
      policyVersion: POLICY_VERSION,
    })
  } catch (error) {
    return NextResponse.json({ error: t('errors.sendFailed') }, { status: 500 })
  }
}
