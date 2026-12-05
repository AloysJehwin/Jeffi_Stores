import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { verifySecondFactorCode } from '@/lib/auth/admin-login'

// Second factor by code: {ticket, code, method?}. method is totp, recovery_code, phone or email_otp; without it
// six digits are an authenticator code and anything else a recovery code.
export async function POST(request: Request) {
  try {
    return await verifySecondFactorCode(request, await request.json().catch(() => ({})), 'admin')
  } catch {
    const t = await getTranslations('admin.core')
    return NextResponse.json({ error: t('api.common.serverError') }, { status: 500 })
  }
}
