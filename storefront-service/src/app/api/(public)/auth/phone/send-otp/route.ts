import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { generateOTP, storePhoneOTP, checkSendPhoneOtpRateLimit, recordSendPhoneOtp } from '@/lib/auth/otp'
import { deliverPhoneOtp } from '@/lib/auth/phone-otp-delivery'
import { queryOne } from '@/lib/shared/db'
import { withApiErrors } from '@storefront/lib/api-messages'
import { storedPhone } from '@/lib/shared/phone'
import { getStoreRegion } from '@/lib/region/store-region-server'

async function post(request: NextRequest) {
  const t = await getTranslations('auth')
  try {
    const authUser = await authenticateAnyUser(request)
    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { phone } = await request.json()
    // An Indian store keeps 10 digits; a store abroad saves E.164.
    const region = await getStoreRegion()
    const cleaned = storedPhone(String(phone || ''), region.country)
    if (!cleaned) {
      return NextResponse.json({ error: t(region.isIndia ? 'errors.invalidMobile' : 'phone.invalidPhoneIntl') }, { status: 400 })
    }

    const taken = await queryOne(
      `SELECT id FROM users
        WHERE phone = $1 AND phone_verified = true AND user_type != 'business' AND id <> $2
        LIMIT 1`,
      [cleaned, authUser.userId]
    )
    if (taken) {
      return NextResponse.json({ error: t('errors.mobileInUse') }, { status: 409 })
    }

    const rateLimit = await checkSendPhoneOtpRateLimit(cleaned, 'shop')
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: t('errors.waitForOtp', { seconds: rateLimit.retryAfter }),
          retryAfter: rateLimit.retryAfter,
        },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfter) } }
      )
    }

    const otp = generateOTP()
    await storePhoneOTP(cleaned, otp, 'shop')

    // WhatsApp first, then SMS, then the account's email (see deliverPhoneOtp).
    const account = await queryOne<{ email: string | null; first_name: string | null }>(
      `SELECT email, first_name FROM users WHERE id = $1`,
      [authUser.userId]
    )
    const channel = await deliverPhoneOtp({ phone: cleaned, otp, email: account?.email, name: account?.first_name })
    if (!channel) {
      return NextResponse.json({ error: t('errors.sendFailedRetry') }, { status: 500 })
    }

    await recordSendPhoneOtp(cleaned, 'shop')

    return NextResponse.json({ message: 'OTP sent', channel, nextCooldown: rateLimit.nextCooldown })
  } catch {
    return NextResponse.json({ error: t('errors.sendFailed') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
