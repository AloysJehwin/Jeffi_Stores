import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { generateOTP, storeOTP, checkSendOtpRateLimit, recordSendOtp } from '@/lib/auth/otp'
import { sendOTPEmail } from '@/lib/email'
import { sendOTPSMS } from '@/lib/shared/sms'
import { sendOTPWhatsApp } from '@/lib/shared/whatsapp'
import { queryOne } from '@/lib/shared/db'
import { POLICY_VERSION } from '@/lib/legals/policies'
import { reviewLoginCode } from '@/lib/auth/review-login'
import { storedPhone } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'

export async function POST(request: NextRequest) {
  const t = await getTranslations('auth')
  try {
    const body = await request.json()
    const { identifier, isSignup, userType, phone, channel } = body
    let { email } = body

    // A store outside India signs its shoppers in by email.
    const resolvedChannel: string = channel && channel !== 'email' && (await getStoreRegion()).isIndia ? channel : 'email'

    // Login can identify an account by email OR verified mobile number. When the
    // supplied identifier is a phone (login-by-phone), resolve it to the account's
    // email so the rest of the flow (OTP store, verify, login) stays email-keyed.
    let deliveryPhone: string | null = phone || null
    if (!isSignup && !email && identifier) {
      // Abroad any 8 digits after a calling code read as a number, so an email never does.
      const region = await getStoreRegion()
      const id = String(identifier)
      const asPhone = region.isIndia || !id.includes('@') ? storedPhone(id, region.country) : null
      if (asPhone) {
        const byPhone = await queryOne<any>(
          userType === 'business'
            ? "SELECT email, phone FROM users WHERE phone = $1 AND phone_verified = true AND user_type = 'business' LIMIT 1"
            : "SELECT email, phone FROM users WHERE phone = $1 AND phone_verified = true AND user_type != 'business' LIMIT 1",
          [asPhone]
        )
        if (!byPhone) {
          return NextResponse.json(
            { error: t('errors.noAccountMobile'), userNotFound: true },
            { status: 404 }
          )
        }
        email = byPhone.email
        deliveryPhone = deliveryPhone || byPhone.phone
      } else {
        email = String(identifier).trim()
      }
    }

    if (!email) {
      return NextResponse.json({ error: t('errors.identifierRequired') }, { status: 400 })
    }

    if (['sms', 'whatsapp'].includes(resolvedChannel) && !deliveryPhone) {
      return NextResponse.json({ error: t('errors.phoneRequired') }, { status: 400 })
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!emailRegex.test(email)) {
      return NextResponse.json({ error: t('errors.invalidEmailFormat') }, { status: 400 })
    }

    const rateLimit = await checkSendOtpRateLimit(email)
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

    if (isSignup) {
      const existingUser = await queryOne(
        userType === 'business'
          ? "SELECT id FROM users WHERE email = $1 AND user_type = 'business'"
          : "SELECT id FROM users WHERE email = $1 AND user_type != 'business'",
        [email.toLowerCase()]
      )

      if (existingUser) {
        return NextResponse.json({ error: t('errors.emailRegistered'), userExists: true }, { status: 400 })
      }
      requiresPolicyAcceptance = true
    } else {
      const existingUser = await queryOne(
        userType === 'business'
          ? "SELECT id, first_name, policies_accepted_version FROM users WHERE email = $1 AND user_type = 'business'"
          : "SELECT id, first_name, policies_accepted_version FROM users WHERE email = $1 AND user_type != 'business'",
        [email.toLowerCase()]
      )

      if (!existingUser) {
        return NextResponse.json(
          { error: t('errors.noAccountEmail'), userNotFound: true },
          { status: 404 }
        )
      }
      requiresPolicyAcceptance = existingUser.policies_accepted_version !== POLICY_VERSION
    }

    const reviewCode = userType === 'business' ? null : reviewLoginCode(email)
    const otp = reviewCode ?? generateOTP()
    await storeOTP(email, otp)

    let sendResult: { success: boolean }
    if (reviewCode) {
      sendResult = { success: true }
    } else if (resolvedChannel === 'sms') {
      const ok = await sendOTPSMS({ phone: deliveryPhone, otp })
      sendResult = { success: ok }
    } else if (resolvedChannel === 'whatsapp') {
      const ok = await sendOTPWhatsApp({ phone: deliveryPhone, otp })
      sendResult = { success: ok }
    } else {
      sendResult = await sendOTPEmail(email, otp)
    }

    if (!sendResult.success) {
      const failure =
        resolvedChannel === 'sms'
          ? t('errors.sendFailedSms')
          : resolvedChannel === 'whatsapp'
            ? t('errors.sendFailedWhatsapp')
            : t('errors.sendFailedEmail')
      return NextResponse.json({ error: failure }, { status: 500 })
    }

    await recordSendOtp(email)

    return NextResponse.json({
      message: `OTP sent successfully via ${resolvedChannel}`,
      email: email.toLowerCase(),
      resolvedEmail: email.toLowerCase(),
      nextCooldown: rateLimit.nextCooldown,
      requiresPolicyAcceptance,
      policyVersion: POLICY_VERSION,
    })
  } catch (error) {
    return NextResponse.json({ error: t('errors.sendFailed') }, { status: 500 })
  }
}
