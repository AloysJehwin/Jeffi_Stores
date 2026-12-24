import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { verifyOTP } from '@/lib/auth/otp'
import { shopCodeKey } from '@/lib/auth/shop-code-key'
import { authMessage } from '@storefront/lib/auth-messages'

export async function POST(request: NextRequest) {
  const t = await getTranslations('auth')
  try {
    const body = await request.json()
    const { email, otp } = body

    if (!email || !otp) {
      return NextResponse.json({ error: t('errors.emailOtpRequired') }, { status: 400 })
    }

    // Only the sign-up pages ask here; a sign-in code goes to its login route.
    const result = await verifyOTP(shopCodeKey(email, 'signup'), otp)

    if (!result.valid) {
      return NextResponse.json({ error: authMessage(result.message, t) }, { status: 400 })
    }

    return NextResponse.json({
      message: result.message,
      valid: true,
    })
  } catch (error) {
    console.error('OTP verification error:', error)
    return NextResponse.json({ error: t('errors.verifyFailed') }, { status: 500 })
  }
}
