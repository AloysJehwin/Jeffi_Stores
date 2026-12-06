import { NextRequest, NextResponse } from 'next/server'
import { verifyOTP, deleteOTP, resetSendOtpCounter } from '@/lib/auth/otp'
import { markEmailVerified } from '@/lib/tenant-registry'
import { accountOwner } from '@controller/lib/ecom/phone-auth'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// Signed-in owner confirms the emailed code; sets email_verified_at. body: { code }.
export async function POST(request: NextRequest) {
  try {
    const owner = await accountOwner(request)
    if (owner instanceof NextResponse) return owner
    const { code } = await request.json().catch(() => ({}))
    if (!code) return NextResponse.json({ error: 'Code is required' }, { status: 400 })

    const result = await verifyOTP(owner.email, String(code))
    if (!result.valid) return NextResponse.json({ error: result.message }, { status: 400 })

    await markEmailVerified(owner.id)
    await deleteOTP(owner.email)
    await resetSendOtpCounter(owner.email)
    return NextResponse.json({ message: await controllerApi('emailVerified'), emailVerified: true })
  } catch {
    return NextResponse.json({ error: await controllerApi('failedToVerifyOtp') }, { status: 500 })
  }
}
