import { NextRequest, NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { authenticateAnyUser } from '@/lib/auth/jwt'
import { verifyPhoneOTP } from '@/lib/auth/otp'
import { queryOne } from '@/lib/shared/db'
import { logActivity } from '@/lib/shared/activity'
import { authMessage } from '@storefront/lib/auth-messages'
import { withApiErrors } from '@storefront/lib/api-messages'

function normalizeIndianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  const cleaned = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits
  return cleaned.length === 10 ? cleaned : null
}

async function post(request: NextRequest) {
  const t = await getTranslations('auth')
  try {
    const authUser = await authenticateAnyUser(request)
    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { phone, otp } = await request.json()
    const cleaned = normalizeIndianPhone(String(phone || ''))
    if (!cleaned || !otp) {
      return NextResponse.json({ error: t('errors.mobileOtpRequired') }, { status: 400 })
    }

    const result = await verifyPhoneOTP(cleaned, String(otp), 'shop')
    if (!result.valid) {
      return NextResponse.json({ error: authMessage(result.message, t) }, { status: 400 })
    }

    let updated
    try {
      updated = await queryOne(
        `UPDATE users
            SET phone = $1, phone_verified = true, phone_verified_at = NOW(), updated_at = NOW()
          WHERE id = $2 AND user_type != 'business'
          RETURNING *`,
        [cleaned, authUser.userId]
      )
    } catch (err: any) {
      if (err?.code === '23505') {
        return NextResponse.json({ error: t('errors.mobileInUse') }, { status: 409 })
      }
      throw err
    }

    if (!updated) {
      return NextResponse.json({ error: t('errors.mobileSaveFailed') }, { status: 500 })
    }

    logActivity({
      userId: authUser.userId,
      kind: 'profile_updated',
      summary: 'Verified mobile number',
      metadata: { field: 'phone_verified' },
    }).catch(() => {})

    return NextResponse.json({
      message: 'Mobile number verified',
      user: {
        id: updated.id,
        email: updated.email,
        firstName: updated.first_name,
        lastName: updated.last_name,
        phone: updated.phone,
        phoneVerified: updated.phone_verified,
      },
    })
  } catch {
    return NextResponse.json({ error: t('errors.verifyFailed') }, { status: 500 })
  }
}

export const POST = withApiErrors(post)
